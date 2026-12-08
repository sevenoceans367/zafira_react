// C3 C · Fleet timeline: what is each vessel doing, and when is it free?
import { h, el, mount, scale, showTip, hideTip } from './dash-kit.js';
import { TRADES, VESSELS, TODAY, DAY_MS, sum, employment, CONTRACTS } from './dash-data.js';
import * as F from './dash-format.js';
import { shell, card } from './dash-shell.js';

const state = { show: new Set(CONTRACTS.map((c) => c.key)), selected: null, sort: 'open' };
const WINDOW = { from: Date.UTC(2026, 6, 1), to: Date.UTC(2027, 2, 31) };

function render() {
  const { body } = shell({
    option: 'C3 · C', name: 'Fleet timeline', tab: 'all',
    note: 'Every vessel as a row, every voyage or charter as a bar, with the day each vessel is free. Point at a bar for details, click it to pin. Sample numbers.',
  });
  const fleet = employment();
  const busyToday = fleet.filter((v) => v.bars.some((b) => b.from <= TODAY && b.to >= TODAY));
  const open30 = fleet.filter((v) => v.openDate <= TODAY + 30 * DAY_MS);
  // Idle days this year: days with no bar, up to today.
  const y0 = Date.UTC(2026, 0, 1);
  const idle = fleet.reduce((s, v) => {
    let n = 0;
    for (let t = y0; t <= TODAY; t += DAY_MS) if (!v.bars.some((b) => b.from <= t && b.to >= t)) n++;
    return s + n;
  }, 0);
  const avail = fleet.length * Math.round((TODAY - y0) / DAY_MS);
  const tiles = h('div', { class: 'tiles' },
    h('div', { class: 'tile' }, h('div', { class: 'k' }, 'Working today'), h('div', { class: 'v' }, `${busyToday.length}`, h('small', {}, ` of ${fleet.length}`)), h('div', { class: 'cmp small' }, `${fleet.length - busyToday.length} waiting for cargo`)),
    h('div', { class: 'tile' }, h('div', { class: 'k' }, 'Free in the next 30 days'), h('div', { class: 'v' }, String(open30.length)), h('div', { class: 'cmp small' }, open30.map((v) => v.name).slice(0, 3).join(', ') + (open30.length > 3 ? '…' : ''))),
    h('div', { class: 'tile' }, h('div', { class: 'k' }, 'Days employed this year'), h('div', { class: 'v' }, F.share(((avail - idle) / avail) * 100)), h('div', { class: 'cmp small' }, `${F.count(idle)} idle days across the fleet`)),
    h('div', { class: 'tile' }, h('div', { class: 'k' }, 'Under TC or period'), h('div', { class: 'v' }, String(fleet.filter((v) => v.bars.some((b) => (b.contract === 'tc' || b.contract === 'period') && b.from <= TODAY && b.to >= TODAY)).length)), h('div', { class: 'cmp small' }, 'vessels on fixed hire today')));

  const chips = h('div', { class: 'ft-chips', role: 'group', 'aria-label': 'Show contract types' },
    ...CONTRACTS.map((c) => h('button', { type: 'button', class: 'ft-chip', 'aria-pressed': String(state.show.has(c.key)), onclick: () => { if (state.show.has(c.key) && state.show.size > 1) state.show.delete(c.key); else state.show.add(c.key); render(); } },
      h('i', { style: `background:var(--c-${c.key})` }), c.label)),
    h('span', { class: 'ft-chip-gap' }),
    h('span', { class: 'legend' }, h('span', {}, h('i', { class: 'ft-idle-swatch' }), 'Waiting'), h('span', {}, h('i', { class: 'line', style: 'background:var(--accent);width:2px;height:12px' }), 'Today')));
  const sortSel = h('label', { class: 'select' }, h('select', { 'aria-label': 'Sort vessels', onchange: (e) => { state.sort = e.target.value; render(); } },
    h('option', { value: 'open', selected: state.sort === 'open' ? true : null }, 'Free soonest first'),
    h('option', { value: 'name', selected: state.sort === 'name' ? true : null }, 'By name'),
    h('option', { value: 'type', selected: state.sort === 'type' ? true : null }, 'By vessel type')));
  const box = h('div');
  const rows = [...fleet].sort((a, b) => (state.sort === 'open' ? a.openDate - b.openDate : state.sort === 'name' ? a.name.localeCompare(b.name) : a.type.localeCompare(b.type) || a.openDate - b.openDate));
  const tl = h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', {}, 'Fleet timeline'), h('span', { class: 'sub' }, 'Jul 2026 to Mar 2027'), h('span', { class: 'act' }, sortSel)), chips, box);

  const detail = h('div');
  const sel = state.selected;
  if (sel) {
    const t = sel.trade;
    detail.append(card(sel.trade ? `${t.vessel} · voyage ${t.voyNo}` : `${sel.vessel} · ${sel.ref}`, CONTRACTS.find((c) => c.key === sel.contract).label,
      h('dl', { class: 'ft-dl' },
        ...(t ? [['Route', `${t.load} to ${t.disch}`], ['Dates', `${F.date(t.start)} to ${F.date(t.end)} (${F.days(t.days)})`], ['Charterer', t.charterer], ['Cargo', `${t.cargo}, ${F.tonnes(t.mt)}`], ['Freight', F.money(t.revenue)], ['TCE', `${F.perDay(t.tce)}, estimate ${F.perDay(t.tceEst)}`]]
          : [['Charterer', sel.block.charterer], ['Period', `${F.date(sel.from)} to ${F.date(sel.to)}`], ['Hire', F.perDay(sel.block.rate)]]).flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
      h('button', { type: 'button', class: 'link', onclick: () => { state.selected = null; render(); } }, 'Close')));
  }

  const openTbl = h('table', { class: 'tbl' },
    h('thead', {}, h('tr', {}, h('th', {}, 'Vessel'), h('th', {}, 'Type'), h('th', {}, 'Free from'), h('th', {}, 'Where'), h('th', {}, 'Now'))),
    h('tbody', {}, ...[...fleet].sort((a, b) => a.openDate - b.openDate).slice(0, 6).map((v) => {
      const now = v.bars.find((b) => b.from <= TODAY && b.to >= TODAY);
      const next = !now && v.bars.find((b) => b.from > TODAY);
      return h('tr', {}, h('td', { class: 'vessel' }, v.name), h('td', {}, v.type),
        h('td', {}, v.openDate <= TODAY ? h('span', { class: 'pill flag' }, 'Free now') : F.date(v.openDate)), h('td', {}, v.openPort || '·'),
        h('td', {}, now ? h('span', { class: 'pill' }, h('i', { style: `background:var(--c-${now.contract})` }), CONTRACTS.find((c) => c.key === now.contract).label) : next ? h('span', { class: 'muted' }, `Waiting, sails ${F.dateShort(next.from)}`) : h('span', { class: 'muted' }, 'Waiting for cargo')));
    })));

  body.append(tiles, tl, h('div', { class: 'grid g-12' }, h('div', { class: sel ? 'span-7 grid' : 'span-12 grid' }, card('Free soonest', 'Next six vessels to come open', h('div', { class: 'tbl-wrap' }, openTbl))), sel ? h('div', { class: 'span-5 grid' }, detail) : null));

  requestAnimationFrame(() => {
    const rowH = 34; const labelW = 170; const rightW = 150; const top = 28;
    mount(box, {
      label: 'Fleet timeline, one row per vessel', height: rows.length * rowH + top + 24,
      draw: ({ svg, w, h: hh }) => {
        const x = scale(WINDOW.from, WINDOW.to, labelW, w - rightW);
        const g = el('g', {}, svg);
        // Month grid
        for (let m = 0; m < 9; m++) {
          const t = Date.UTC(2026, 6 + m, 1);
          el('line', { x1: x(t), x2: x(t), y1: top - 6, y2: hh, class: 'k-grid' }, g);
          const label = el('text', { x: x(t) + 4, y: 14, class: 'k-tick' }, g); label.textContent = `${F.monthName((6 + m) % 12)}${(6 + m) % 12 === 0 ? ' 2027' : ''}`;
        }
        const hdr = el('text', { x: w - rightW + 12, y: 14, class: 'k-tick' }, g); hdr.textContent = 'Free from';
        const marks = [];
        rows.forEach((v, i) => {
          const yy = top + i * rowH;
          if (i % 2 === 1) el('rect', { x: 0, y: yy - 4, width: w, height: rowH, class: 'ft-stripe' }, g);
          const nm = el('text', { x: 0, y: yy + 13, class: 'k-label k-label-strong' }, g); nm.textContent = v.name;
          const ty = el('text', { x: 0, y: yy + 26, class: 'k-tick' }, g); ty.textContent = v.type;
          // Waiting time: hatched band behind the bars, from window start to window end.
          el('rect', { x: labelW, y: yy + 4, width: w - rightW - labelW, height: 18, class: 'ft-idle', rx: 4 }, g);
          v.bars.filter((b) => b.to >= WINDOW.from && b.from <= WINDOW.to).forEach((b) => {
            const x1 = Math.max(labelW, x(b.from)); const x2 = Math.min(w - rightW, x(b.to));
            const on = state.show.has(b.contract);
            const isSel = state.selected && state.selected.ref === b.ref && state.selected.vessel === v.name;
            const r = el('rect', { x: x1 + 1, y: yy + 4, width: Math.max(2, x2 - x1 - 2), height: 18, rx: 4, class: `ft-bar${on ? '' : ' is-off'}${isSel ? ' is-sel' : ''}`, style: `fill:var(--c-${b.contract})`, 'data-s': b.contract }, g);
            if (on && x2 - x1 > 64 && b.trade) { const lt = el('text', { x: x1 + 7, y: yy + 17, class: `ft-bar-label on-${b.contract}` }, g); lt.textContent = b.trade.disch; }
            if (on && x2 - x1 > 90 && !b.trade) { const lt = el('text', { x: x1 + 7, y: yy + 17, class: `ft-bar-label on-${b.contract}` }, g); lt.textContent = `${CONTRACTS.find((c) => c.key === b.contract).label} · ${b.block.charterer}`; }
            if (!on) return;
            const lines = b.trade
              ? [`${v.name} · ${b.trade.voyNo}`, `${b.trade.load} to ${b.trade.disch}`, `${F.dateShort(b.from)} to ${F.dateShort(b.to)} · ${F.days(b.trade.days)}`, `${CONTRACTS.find((c) => c.key === b.contract).label} · ${F.perDay(b.trade.tce)}`]
              : [`${v.name} · ${b.ref}`, b.block.charterer, `${F.date(b.from)} to ${F.date(b.to)}`, `Hire ${F.perDay(b.block.rate)}`];
            marks.push({ node: r, rect: () => r.getBoundingClientRect(), lines, onClick: () => { state.selected = { ...b, vessel: v.name }; render(); } });
          });
          const of = el('text', { x: w - rightW + 12, y: yy + 13, class: 'k-value' }, g); of.textContent = v.openDate <= TODAY ? 'Free now' : F.dateShort(v.openDate);
          const op = el('text', { x: w - rightW + 12, y: yy + 26, class: 'k-tick' }, g); op.textContent = (v.openPort || '').replace('Redelivery port to confirm', 'Port to confirm');
        });
        const tx = x(TODAY);
        el('line', { x1: tx, x2: tx, y1: top - 6, y2: hh - 16, class: 'ft-today' }, g);
        const tl2 = el('text', { x: tx, y: hh - 3, class: 'ft-today-label', 'text-anchor': 'middle' }, g); tl2.textContent = `Today, ${F.dateShort(TODAY)}`;
        return marks;
      },
    });
    window.__ready = true;
  });
}

const css = document.createElement('style');
css.textContent = `
.ft-chips { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.ft-chip { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--line); background: var(--card); color: var(--ink-2); font-weight: 600; font-size: 12px; padding: 4px 10px; border-radius: 999px; cursor: pointer; }
.ft-chip i { width: 9px; height: 9px; border-radius: 3px; }
.ft-chip[aria-pressed='false'] { opacity: 0.55; text-decoration: line-through; }
.ft-chip:hover { border-color: var(--line-strong); color: var(--ink); }
.ft-chip-gap { flex: 1; }
.ft-stripe { fill: var(--card-2); }
.ft-idle { fill: var(--grid); }
.ft-idle-swatch { width: 14px !important; height: 10px !important; background: var(--grid); border-radius: 3px; }
.ft-bar { transition: opacity 120ms ease-out; }
.ft-bar.is-off { opacity: 0.12; }
.ft-bar.is-sel, .ft-bar.is-active { stroke: var(--ink); stroke-width: 2; }
.kit-box.has-active .ft-bar:not(.is-active):not(.is-off) { opacity: 0.55; }
.ft-bar-label { fill: #ffffff; font: 600 11px var(--font); pointer-events: none; }
.ft-bar-label.on-spot, .ft-bar-label.on-tc { fill: #141b25; }
:root[data-theme='dark'] .ft-bar-label.on-coa { fill: #141b25; }
.ft-today { stroke: var(--accent); stroke-width: 2; }
.ft-today-label { fill: var(--accent); font: 700 11px var(--font); }
.ft-dl { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 6px 14px; margin: 0; }
.ft-dl dt { color: var(--ink-3); } .ft-dl dd { margin: 0; font-weight: 500; }
`;
document.head.append(css);
void TRADES; void VESSELS; void sum; void showTip; void hideTip;
render();
