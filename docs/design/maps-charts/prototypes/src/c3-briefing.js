// C3 E · Briefing: the dashboard reads like a short report. Each finding is a sentence with its chart.
import { h, lines, hbars } from './dash-kit.js';
import { TRADES, PERIODS, TODAY, DAY_MS, sum, weightedTce, groupBy, receivables, employment } from './dash-data.js';
import * as F from './dash-format.js';
import { shell } from './dash-shell.js';

const state = { period: 'ytd' };

/** A number in the text that lights up its mark in the chart below it. */
function ref(text, target) {
  const s = h('button', { type: 'button', class: 'br-ref' }, text);
  const on = () => document.querySelectorAll(target).forEach((n) => n.classList.add('br-lit'));
  const off = () => document.querySelectorAll('.br-lit').forEach((n) => n.classList.remove('br-lit'));
  s.addEventListener('pointerenter', on); s.addEventListener('pointerleave', off); s.addEventListener('focus', on); s.addEventListener('blur', off);
  return s;
}

function render() {
  const p = PERIODS[state.period];
  const { body } = shell({
    option: 'C3 · E', name: 'Briefing', period: state.period,
    note: 'The page reads like a short report: each finding is one sentence with the chart that proves it. Point at a number in the text to see it in the chart. Sample numbers.',
    onPeriod: (k) => { state.period = k; render(); },
  });
  const spot = TRADES.filter((t) => t.contract === 'spot');
  const fixed = spot.filter((t) => t.cp >= p.from && t.cp <= p.to);
  const fixedPrev = p.prevFrom ? spot.filter((t) => t.cp >= p.prevFrom && t.cp <= p.prevTo) : [];
  const rev = sum(fixed, 'revenue'); const revPrev = sum(fixedPrev, 'revenue');
  const ch = revPrev ? ((rev - revPrev) / revPrev) * 100 : null;
  const year = new Date(p.from).getUTCFullYear();
  const done = (y) => spot.filter((t) => new Date(t.end).getUTCFullYear() === y && t.end <= TODAY);
  const tceM = (y) => Array.from({ length: 12 }, (_, m) => { const a = done(y).filter((t) => new Date(t.end).getUTCMonth() === m); return a.length ? weightedTce(a) : null; });
  const tNow = tceM(year); const tPrev = tceM(year - 1);
  const valid = tNow.map((v, i) => [v, i]).filter(([v]) => v != null);
  const best = valid.reduce((a, b) => (b[0] > a[0] ? b : a));
  const avg = weightedTce(done(year));
  const avgPrev = weightedTce(done(year - 1).filter((t) => t.end <= TODAY - 365 * DAY_MS));
  const tceCh = avgPrev ? ((avg - avgPrev) / avgPrev) * 100 : 0;

  const byCh = [...groupBy(fixed, 'charterer')].map(([k, a]) => ({ key: k, label: k, value: sum(a, 'revenue') })).sort((a, b) => b.value - a.value);
  const topShare = (byCh[0].value / (rev || 1)) * 100;
  const recv = receivables('spot');
  const late = recv.open.filter((t) => t.age > 60).sort((a, b) => b.age - a.age);
  const fleet = employment().filter((v) => v.openDate <= TODAY + 21 * DAY_MS).sort((a, b) => a.openDate - b.openDate);
  const below = done(year).filter((t) => t.tce < t.tceEst);

  const lede = h('header', { class: 'br-lede' },
    h('p', { class: 'br-kicker' }, `${p.label} · Spot · as of ${F.date(TODAY)}`),
    h('h2', { class: 'br-head' }, `${F.money(rev)} of freight booked from ${fixed.length} trades`,
      ch != null ? h('span', { class: ch >= 0 ? 'br-up' : 'br-down' }, `, ${Math.abs(ch).toFixed(0)}% ${ch >= 0 ? 'above' : 'below'} last year.`) : '.'),
    h('p', { class: 'br-sub' }, `Average TCE is ${F.perDay(avg)}. ${below.length} of ${done(year).length} finished voyages came in under their estimate. ${late.length ? `${late.length} invoices are over 60 days old.` : 'No invoice is over 60 days old.'}`));

  const tceBox = h('div');
  const s1 = h('article', { class: 'br-story' },
    h('h3', {}, Math.abs(tceCh) < 1.5 ? 'Earnings per day held level with last year' : `Earnings per day ${tceCh > 0 ? 'up' : 'down'} ${F.share(Math.abs(tceCh))} on last year`),
    h('p', {}, 'Spot TCE averaged ', ref(F.perDay(avg), '.k-line[data-s="now"]'), ` this year. The best month was `, ref(`${F.monthName(best[1])}, at ${F.perDay(best[0])}`, `.br-best`), ', and last year is shown in grey for comparison.'),
    tceBox);

  const chBox = h('div');
  const s2 = h('article', { class: 'br-story' },
    h('h3', {}, `Our biggest charterer gave ${F.share(topShare)} of freight`),
    h('p', {}, ref(byCh[0].label, '.k-row:first-of-type path'), ` gave ${F.money(byCh[0].value)}, ${F.share(topShare)} of the period. The next two together gave `, ref(F.money(byCh[1].value + byCh[2].value), '.k-row:nth-of-type(2) path, .k-row:nth-of-type(3) path'), '.'),
    chBox);

  const s3 = h('article', { class: 'br-story br-two' },
    h('div', {},
      h('h3', {}, late.length ? `${late.length} invoices need chasing` : 'Nothing to chase'),
      h('p', {}, late.length ? `${F.money(sum(late, 'revenue'))} has been unpaid for more than 60 days.` : 'Every invoice is under 60 days old.'),
      h('ul', { class: 'br-list' }, ...late.map((t) => h('li', {}, h('b', {}, t.charterer), h('span', {}, `${t.vessel} ${t.voyNo} · ${F.money(t.revenue)} · ${t.age} days`))))),
    h('div', {},
      h('h3', {}, `${fleet.length} vessels come free in three weeks`),
      h('p', {}, 'Worth offering now.'),
      h('ul', { class: 'br-list' }, ...fleet.map((v) => h('li', {}, h('b', {}, v.name), h('span', {}, `${v.type} · ${v.openDate <= TODAY ? 'free now' : `free ${F.dateShort(v.openDate)}`}${v.openPort ? ` · ${v.openPort.replace('Redelivery port to confirm', 'port to confirm')}` : ''}`))))));

  body.append(h('div', { class: 'br-page' }, lede, s1, s2, s3));

  requestAnimationFrame(() => {
    lines(tceBox, {
      label: 'Average TCE by month', height: 230, categories: Array.from({ length: 12 }, (_, i) => F.monthName(i)),
      series: [{ key: 'prev', label: String(year - 1), color: 'var(--base)', values: tPrev, faint: true }, { key: 'now', label: String(year), color: 'var(--c-single)', values: tNow }],
      tick: F.perDayTick, highlightLast: true,
      tip: (i) => [F.monthName(i), `${year}: ${tNow[i] ? F.perDay(tNow[i]) : 'no voyages'}`, `${year - 1}: ${tPrev[i] ? F.perDay(tPrev[i]) : 'no voyages'}`],
    });
    // Mark the best month with a labelled ring.
    const pts = tceBox.querySelectorAll('.k-pt');
    const idx = valid.findIndex(([, i]) => i === best[1]);
    const node = pts[idx];
    if (node) { const c = node.querySelector('circle:last-child'); if (c) { c.classList.add('br-best'); c.style.opacity = '1'; } }
    hbars(chBox, { label: 'Freight by charterer', rows: byCh.map((r, i) => ({ ...r, color: i === 0 ? 'var(--c-single)' : 'var(--c-context)' })), fmt: F.money, labelW: 168 });
    window.__ready = true;
  });
}

const css = document.createElement('style');
css.textContent = `
.br-page { max-width: 880px; margin: 8px auto 0; width: 100%; display: grid; gap: 28px; }
.br-lede { display: grid; gap: 10px; padding-bottom: 20px; border-bottom: 1px solid var(--line); }
.br-kicker { color: var(--ink-3); font-weight: 600; font-size: 12px; }
.br-head { font: 600 30px/1.2 var(--font-head); letter-spacing: -0.015em; max-width: 26ch; }
.br-up { color: var(--good); } .br-down { color: var(--bad); }
.br-sub { font-size: 15px; color: var(--ink-2); max-width: 64ch; }
.br-story { display: grid; gap: 10px; }
.br-story h3 { font: 600 18px/1.3 var(--font-head); }
.br-story > p { font-size: 14.5px; color: var(--ink-2); max-width: 66ch; line-height: 1.6; }
.br-two { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px; padding-top: 20px; border-top: 1px solid var(--line); }
@media (max-width: 760px) { .br-two { grid-template-columns: minmax(0, 1fr); } .br-head { font-size: 24px; } }
.br-two > div { display: grid; gap: 8px; align-content: start; }
.br-two p { color: var(--ink-2); }
.br-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 0; }
.br-list li { display: grid; gap: 1px; padding: 8px 0; border-bottom: 1px solid var(--grid); }
.br-list b { font-weight: 600; } .br-list span { color: var(--ink-3); font-size: 12.5px; }
.br-ref { all: unset; font-weight: 700; color: var(--ink); border-bottom: 2px solid color-mix(in oklab, var(--c-single) 45%, transparent); cursor: default; }
.br-ref:hover, .br-ref:focus-visible { background: color-mix(in oklab, var(--c-single) 12%, transparent); border-bottom-color: var(--c-single); }
.br-lit { stroke: var(--accent) !important; stroke-width: 3 !important; }
path.br-lit { fill: var(--c-hi) !important; stroke: none !important; }
.k-line.br-lit { stroke: var(--c-hi) !important; fill: none !important; }
circle.br-best { opacity: 1 !important; stroke: var(--card); }
circle.br-best.br-lit { r: 7; fill: var(--c-hi) !important; }
`;
document.head.append(css);
render();
