// Page frame shared by the C3 dashboard options: a mockup note, V5's page header with filters, and the contract tabs.
// Only the page's own content is drawn. V5's sidebar, top bar and logo stay as they are and are not redrawn here.
import './dash.css';
import { h, themeSwitch } from './dash-kit.js';
import { PERIODS } from './dash-data.js';
import { setNumberStyle } from './dash-format.js';

export const TABS = [
  { key: 'spot', label: 'Spot', color: 'var(--c-spot)' },
  { key: 'tc', label: 'TC', color: 'var(--c-tc)' },
  { key: 'coa', label: 'COAs', color: 'var(--c-coa)' },
  { key: 'period', label: 'Periods', color: 'var(--c-period)' },
  { key: 'all', label: 'All Contracts', color: 'var(--c-single)' },
];

/**
 * opts: { option: 'C3 · A', name, tab: 'spot', note, onPeriod(periodKey), period }
 * returns { root, body, period }
 */
export function shell({ option, name, tab = 'spot', note, period = 'ytd', onPeriod, extraCtrls = [] }) {
  document.documentElement.dataset.colours = 'contract';
  setNumberStyle('a');
  const root = document.getElementById('app');
  const periodSel = h('select', { 'aria-label': 'Period' },
    ...Object.values(PERIODS).map((p) => h('option', { value: p.key, selected: p.key === period ? true : null }, p.label)));
  periodSel.addEventListener('change', () => onPeriod?.(periodSel.value));
  const head = h('div', { class: 'dash-head' },
    h('h1', {}, 'Commercial Performance'),
    h('div', { class: 'filters' },
      h('div', { class: 'seg', role: 'group', 'aria-label': 'View as' },
        h('button', { type: 'button', 'aria-pressed': 'false' }, 'Operator'),
        h('button', { type: 'button', 'aria-pressed': 'false' }, 'Owner'),
        h('button', { type: 'button', 'aria-pressed': 'true' }, 'Mixed')),
      h('label', { class: 'select' }, h('select', { 'aria-label': 'Business type' }, h('option', {}, 'Tankers'))),
      h('label', { class: 'select' }, periodSel)));
  const tabs = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Contract type' },
    ...TABS.map((t) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(t.key === tab), disabled: t.key === tab ? null : true, title: t.key === tab ? null : 'Same layout, other data' },
      h('i', { class: 'dot', style: `background:${t.color}` }), t.label)));
  const mock = h('div', { class: 'mock-note' },
    h('span', {}, h('b', {}, `${option}: ${name}. `), note || 'Sample numbers. Only the dashboard area is shown; the V5 sidebar and top bar stay as they are.'),
    h('div', { class: 'ctrls' }, ...extraCtrls, themeSwitch()));
  const body = h('div', { class: 'grid' });
  root.replaceChildren(h('div', { class: 'dash' }, mock, head, tabs, body));
  return { root, body, periodSel };
}

export function deltaChip(now, prev, { invert = false, fmt } = {}) {
  if (prev == null || prev === 0) return h('span', { class: 'delta flat' }, 'New');
  const ch = ((now - prev) / Math.abs(prev)) * 100;
  const good = invert ? ch < 0 : ch > 0;
  const cls = Math.abs(ch) < 0.5 ? 'flat' : good ? 'up' : 'down';
  const arrow = ch > 0.5 ? '▲' : ch < -0.5 ? '▼' : '■';
  return h('span', { class: `delta ${cls}`, title: fmt ? `Was ${fmt(prev)}` : null }, `${arrow} ${Math.abs(ch).toFixed(0)}%`);
}

export function card(title, sub, ...kids) {
  return h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', {}, title), sub ? h('span', { class: 'sub' }, sub) : null), ...kids);
}
