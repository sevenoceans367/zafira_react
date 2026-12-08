// C2: the same charts drawn with each colour set and each number style.
import './dash.css';
import { h, themeSwitch, segmented, columns, hbars, lines, segbar, diverging, spark, legendFor } from './dash-kit.js';
import { TRADES, VESSELS, TODAY, DAY_MS, sum, weightedTce, groupBy, CONTRACTS, CARGOES } from './dash-data.js';
import * as F from './dash-format.js';

const COLOURS = {
  contract: { letter: 'A', name: 'Contract colours', line: 'Each contract type keeps one colour everywhere, matching the tabs. Every other chart is one navy colour.' },
  navy: { letter: 'B', name: 'Navy and one highlight', line: 'Charts are navy. Orange marks the one thing to look at. Contract types are told apart by labels and small side-by-side charts.' },
  eight: { letter: 'C', name: 'Eight colours', line: 'A set of eight tested colours. Any chart can split by contract, cargo or desk, with a legend for each.' },
  calm: { letter: 'D', name: 'Calm tones', line: 'The contract colours of A, toned down, with a slate blue for single charts. Quieter on screens full of charts.' },
  quiet: { letter: 'E', name: 'Grey until you point', line: 'Charts rest in greys. Pointing at a month, a bar or a legend item lights it in its own colour. The calmest look; colour appears where you look.' },
};
const CHECKS = {
  contract: { light: 'Passes. Closest neighbours differ by 22 (target 8) for colour-blind readers. Orange and teal are below 3:1 on white, so they always carry a label.', dark: 'Passes. Closest neighbours differ by 15.1 for colour-blind readers; all four clear 3:1.' },
  navy: { light: 'Nothing to clash: one colour plus orange. Navy is 9.6:1 on white, orange 3.1:1.', dark: 'Navy 6.0:1 and orange 6.6:1 on the dark card.' },
  calm: { light: 'Passes. Closest neighbours differ by 14.6 for colour-blind readers; all four clear 3:1 on white.', dark: 'Passes. Closest neighbours differ by 11.4; all four clear 3:1.' },
  quiet: { light: 'At rest three of the four greys are below 3:1 on white (1.6 to 2.6), so labels and the legend carry the meaning. Lit colours are the contract colours of A.', dark: 'At rest three greys are below 3:1 (1.9 to 2.9). Lit colours are the contract colours of A.' },
  eight: { light: 'Passes for neighbours (closest 11.8). Four colours are below 3:1 on white, so labels or a table are needed. Any two of the eight side by side are not always safe: scatter-type charts must use three.', dark: 'Passes for neighbours (closest 10.1); all eight clear 3:1.' },
};

const root = document.documentElement;
const params = new URLSearchParams(location.search);
let colours = params.get('colours') || document.body.dataset.colours || 'contract';
let numbers = params.get('numbers') || document.body.dataset.numbers || 'a';
root.dataset.colours = colours;
F.setNumberStyle(numbers);

const YEAR = 2026;
const MONTHS = Array.from({ length: 12 }, (_, i) => F.monthName(i));
const curMonth = new Date(TODAY).getUTCMonth();

// Revenue earned per month, spread over voyage days, for every contract type.
function earnedByMonth(year) {
  const out = Object.fromEntries(CONTRACTS.map((c) => [c.key, Array(12).fill(0)]));
  const add = (contract, from, to, perDay) => {
    for (let t = from; t < to; t += DAY_MS) {
      const x = new Date(t);
      if (x.getUTCFullYear() === year && t <= TODAY) out[contract][x.getUTCMonth()] += perDay;
    }
  };
  TRADES.forEach((t) => add(t.contract, t.start, t.end, t.revenue / t.days));
  VESSELS.forEach((v) => v.blocks.forEach((b) => add(b.contract, b.from, b.to, b.rate)));
  return out;
}
const earned = earnedByMonth(YEAR);
const earnedPrev = earnedByMonth(YEAR - 1);
const spot = TRADES.filter((t) => t.contract === 'spot');
const doneYear = (y) => spot.filter((t) => new Date(t.end).getUTCFullYear() === y && t.end <= TODAY);
const tceByMonth = (y) => MONTHS.map((_, m) => { const a = doneYear(y).filter((t) => new Date(t.end).getUTCMonth() === m); return a.length ? weightedTce(a) : null; });
const tceNow = tceByMonth(YEAR); const tcePrev = tceByMonth(YEAR - 1);
const fixedYtd = spot.filter((t) => t.cp >= Date.UTC(YEAR, 0, 1) && t.cp <= TODAY);
const fixedPrev = spot.filter((t) => t.cp >= Date.UTC(YEAR - 1, 0, 1) && t.cp <= TODAY - 365 * DAY_MS);
const doneYtd = doneYear(YEAR);

function tiles() {
  const rev = sum(fixedYtd, 'revenue'); const revP = sum(fixedPrev, 'revenue');
  const tce = weightedTce(doneYtd);
  const est = Math.round(sum(doneYtd, (t) => t.tceEst * t.days) / sum(doneYtd, 'days'));
  const vsEst = ((tce - est) / est) * 100;
  const monthly = (arr) => MONTHS.map((_, m) => sum(arr.filter((t) => new Date(t.cp).getUTCMonth() === m), 'revenue'));
  const cum = (a) => a.map((_, i) => a.slice(0, i + 1).reduce((s, v) => s + v, 0));
  const lossNote = doneYtd.filter((t) => t.tce < t.tceEst).length;
  const mk = (k, v, d, sparkVals, prevVals, cmp) => {
    const sp = h('div');
    const t = h('div', { class: 'tile' }, h('div', { class: 'k' }, k), h('div', { class: 'mid' }, h('div', { class: 'v' }, v), sparkVals ? sp : null), h('div', { class: 'line2' }, d, h('span', {}, cmp)));
    if (sparkVals) spark(sp, sparkVals, { color: colours === 'navy' ? 'var(--c-single)' : 'var(--c-single)', prev: prevVals });
    return t;
  };
  const delta = (now, prev, invert) => { const ch = ((now - prev) / Math.abs(prev)) * 100; const good = invert ? ch < 0 : ch > 0; return h('span', { class: `delta ${Math.abs(ch) < 0.5 ? 'flat' : good ? 'up' : 'down'}` }, `${ch > 0 ? '▲' : '▼'} ${F.share(Math.abs(ch))}`); };
  return h('div', { class: 'tiles' },
    mk('Freight booked this year', F.money(rev), delta(rev, revP), cum(monthly(fixedYtd)).slice(0, curMonth + 1), cum(monthly(fixedPrev)).slice(0, curMonth + 1), `was ${F.money(revP)}`),
    mk('Trades fixed', F.count(fixedYtd.length), delta(fixedYtd.length, fixedPrev.length), null, null, `was ${fixedPrev.length}`),
    mk('Average TCE', F.perDay(tce), delta(tce, weightedTce(doneYear(YEAR - 1).filter((t) => t.end <= TODAY - 365 * DAY_MS))), null, null, 'vs last year'),
    mk('TCE against estimate', F.pct(vsEst), h('span', { class: `delta ${vsEst >= 0 ? 'up' : 'down'}` }, vsEst >= 0 ? '▲ above' : '▼ below'), null, null, `${lossNote} of ${doneYtd.length} voyages below`));
}

function legend(items) {
  return h('div', { class: 'legend' }, ...items.map((i) => h('span', {}, h('i', { class: i.cls || '', style: i.color ? `background:${i.color}` : null }), i.label)));
}
const cvar = (k) => `var(--c-${k})`;

function card(title, sub, ...kids) { return h('section', { class: 'card' }, h('div', { class: 'card-head' }, h('h2', {}, title), sub ? h('span', { class: 'sub' }, sub) : null), ...kids); }

function monthlyCard() {
  const unit = F.moneyUnitNote();
  if (colours === 'navy') {
    const wrap = h('div', { class: 'grid g-2' });
    const order = ['spot', 'tc', 'coa', 'period'];
    const max = Math.max(...order.flatMap((k) => earned[k]));
    order.forEach((k) => {
      const box = h('div');
      const lab = CONTRACTS.find((c) => c.key === k).label;
      wrap.append(h('div', {}, h('div', { class: 'small', style: 'font-weight:600;margin-bottom:4px' }, lab, h('span', { class: 'muted' }, ` · ${F.money(sum(earned[k], (v) => v))} this year`)), box));
      requestAnimationFrame(() => columns(box, {
        label: `${lab} revenue by month`, height: 120, categories: MONTHS.map((m) => m[0]),
        series: [{ key: k, label: lab, color: 'var(--c-single)', values: earned[k].map((v, i) => (i === curMonth ? 0 : v)) }, { key: 'now', label: 'This month so far', color: 'var(--c-hi)', values: earned[k].map((v, i) => (i === curMonth ? v : 0)) }],
        tick: (v) => (v === 0 ? '' : F.moneyTick(v)), highlight: curMonth,
        tip: (i) => [`${lab}, ${MONTHS[i]} ${YEAR}${i === curMonth ? ' so far' : ''}`, F.money(earned[k][i])],
        ghost: null,
      }));
      void max;
    });
    return card('Revenue earned by month', `${YEAR} · ${unit} · one small chart per contract type`, wrap, h('p', { class: 'small muted' }, 'Orange is this month so far. Each small chart has its own scale, so compare the numbers, not the heights.'));
  }
  const box = h('div');
  const order = CONTRACTS.map((c) => c.key);
  requestAnimationFrame(() => columns(box, {
    label: 'Revenue earned by month and contract type', height: 240, categories: MONTHS,
    series: order.map((k) => ({ key: k, label: CONTRACTS.find((c) => c.key === k).label, color: cvar(k), values: earned[k] })),
    tick: F.moneyTick, highlight: curMonth,
    tip: (i) => [`${MONTHS[i]} ${YEAR}${i === curMonth ? ' so far' : ''}`, ...order.map((k) => `${CONTRACTS.find((c) => c.key === k).label}: ${F.money(earned[k][i])}`), `Total: ${F.money(order.reduce((s, k) => s + earned[k][i], 0))}`],
  }));
  const el = card('Revenue earned by month', `${YEAR} · ${unit}`, legendFor(() => el, order.map((k) => ({ key: k, label: CONTRACTS.find((c) => c.key === k).label, color: cvar(k) }))), box);
  return el;
}

function tceCard() {
  const box = h('div');
  const nowColor = colours === 'eight' ? 'var(--c-1)' : 'var(--c-single)';
  const prevColor = colours === 'eight' ? 'var(--c-2)' : 'var(--base)';
  requestAnimationFrame(() => lines(box, {
    label: 'Average TCE by month, this year and last year', height: 230, categories: MONTHS,
    series: [{ label: String(YEAR - 1), color: prevColor, values: tcePrev, faint: colours !== 'eight' }, { label: String(YEAR), color: colours === 'navy' ? 'var(--c-single)' : nowColor, values: tceNow }],
    tick: F.perDayTick, highlightLast: true,
    tip: (i) => [MONTHS[i], `${YEAR}: ${tceNow[i] ? F.perDay(tceNow[i]) : 'no voyages'}`, `${YEAR - 1}: ${tcePrev[i] ? F.perDay(tcePrev[i]) : 'no voyages'}`],
  }));
  if (colours === 'navy') requestAnimationFrame(() => { const dots = box.querySelectorAll('.k-dot'); const last = dots[dots.length - 1]; if (last) last.style.fill = 'var(--c-hi)'; });
  return card('Average TCE', `Spot voyages completed, by month · ${F.moneyUnitNote()} per day`, box);
}

function chartererCard() {
  const box = h('div');
  const g = groupBy(fixedYtd, 'charterer');
  const gp = groupBy(fixedPrev, 'charterer');
  const rows = [...g].map(([k, a]) => ({ key: k, label: k, value: sum(a, 'revenue'), prev: sum(gp.get(k) || [], 'revenue') })).sort((a, b) => b.value - a.value);
  if (colours === 'navy') rows[0].color = 'var(--c-hi)';
  requestAnimationFrame(() => hbars(box, { label: 'Freight by charterer this year', rows, fmt: F.money, prev: true, labelW: 168, color: colours === 'eight' ? 'var(--c-1)' : 'var(--c-single)', tip: (r) => [r.label, `This year: ${F.money(r.value)}`, `Same days last year: ${F.money(r.prev)}`] }));
  return card('Freight by charterer', `Spot, fixed this year · ${F.moneyUnitNote()}`, legend([{ label: 'This year', color: colours === 'eight' ? 'var(--c-1)' : 'var(--c-single)' }, { label: 'Same days last year', cls: 'line', color: 'var(--ink-2)' }]), box);
}

function cargoCard() {
  const box = h('div');
  const carried = TRADES.filter((t) => new Date(t.end).getUTCFullYear() === YEAR && t.end <= TODAY);
  if (colours === 'eight') {
    const qs = ['Q1', 'Q2', 'Q3', 'Q4 so far'];
    const series = CARGOES.map((c, i) => ({ key: c, label: c, color: `var(--c-${i + 1})`, values: qs.map((_, q) => sum(carried.filter((t) => t.cargo === c && Math.floor(new Date(t.end).getUTCMonth() / 3) === q), 'mt')) }));
    requestAnimationFrame(() => columns(box, { label: 'Cargo carried by quarter', height: 220, categories: qs, series, tick: (v) => F.tonnesShort(v).replace(' MT', ''), tip: (i) => [`${qs[i]} ${YEAR}`, ...series.map((s) => `${s.label}: ${F.tonnes(s.values[i])}`)] }));
    const el = card('Cargo carried', `${YEAR} · by quarter · metric tonnes`, legendFor(() => el, series.map((s) => ({ key: s.key, label: s.label, color: s.color }))), box);
    return el;
  }
  const g = groupBy(carried, 'cargo');
  const rows = CARGOES.map((c) => ({ key: c, label: c, value: sum(g.get(c) || [], 'mt') })).sort((a, b) => b.value - a.value);
  requestAnimationFrame(() => hbars(box, { label: 'Cargo carried this year', rows, fmt: F.tonnes, labelW: 130, color: 'var(--c-single)' }));
  return card('Cargo carried', `${YEAR} · metric tonnes`, box);
}

function mixCard() {
  const box = h('div');
  const parts = CONTRACTS.map((c) => ({ key: c.key, label: c.label, value: sum(earned[c.key], (v) => v), color: cvar(c.key) }));
  requestAnimationFrame(() => segbar(box, { label: 'Revenue by contract type', parts, fmt: (v, tot) => F.share((v / tot) * 100), tip: (p, tot) => [p.label, F.money(p.value), `${F.share((p.value / tot) * 100)} of revenue`] }));
  const tot = parts.reduce((s, p) => s + p.value, 0);
  const el = card('Contract mix', `Share of revenue earned in ${YEAR}`, box, legendFor(() => el, parts.map((p) => ({ key: p.key, label: `${p.label} ${F.share((p.value / tot) * 100)}`, color: p.color }))));
  return el;
}

function resultCard() {
  const box = h('div');
  const last = doneYtd.slice(-10).reverse();
  const rows = last.map((t) => ({ label: `${t.vessel} ${t.voyNo}`, value: (t.tce - t.tceEst) * t.days }));
  const posName = { contract: 'green', navy: 'navy', eight: 'blue', calm: 'green', quiet: 'green' }[colours];
  const negName = { contract: 'red', navy: 'orange', eight: 'red', calm: 'red', quiet: 'red' }[colours];
  requestAnimationFrame(() => diverging(box, { label: 'Result against estimate, last 10 voyages', rows, fmt: (v) => F.money(v), labelW: 150 }));
  return card('Result against estimate', `Last 10 completed voyages · ${F.moneyUnitNote()}`, box, h('p', { class: 'small muted' }, `Better than estimate in ${posName}, worse in ${negName}. Arrows carry the meaning, not only the colour.`));
}

function rulesCard() {
  const rows = [
    ['Money', F.money(18640000), F.moneyTick(20000000), F.moneyFull(18640000), `${F.money(18640000, { precise: true })}`],
    ['Smaller money', F.money(385000), F.moneyTick(400000), F.moneyFull(385000), F.money(385000)],
    ['Money per day', F.perDay(26800), F.perDayTick(25000), F.moneyFull(26800), F.perDay(26800)],
    ['A loss', F.money(-1240000), F.moneyTick(-1000000), F.moneyFull(-1240000), F.money(-1240000)],
    ['Change', F.pct(12.4), '', F.pct(12.4), F.pct(12.4)],
    ['Cargo', F.tonnesShort(220000), F.tonnesShort(250000), F.tonnes(220000), F.tonnes(220000)],
    ['Distance', F.nm(2924.961), '', F.nm(2924.961), F.nm(2924.961)],
  ];
  const tbl = h('table', { class: 'tbl' },
    h('thead', {}, h('tr', {}, h('th', {}, 'Kind'), h('th', {}, 'Tile or label'), h('th', {}, 'Chart axis'), h('th', { class: 'num' }, 'Table, USD'), h('th', {}, 'Hover box'))),
    h('tbody', {}, ...rows.map((r) => h('tr', {}, h('td', { class: 'vessel' }, r[0]), h('td', {}, r[1]), h('td', { class: 'muted' }, r[2] || '·'), h('td', { class: 'num' }, r[3]), h('td', {}, r[4])))));
  return card('How numbers are written', F.NUMBER_STYLES[numbers].name, h('div', { class: 'tbl-wrap' }, tbl),
    h('p', { class: 'small muted' }, 'Same in every style: 1,234,567 grouping everywhere (never 12,34,567), tables show every digit, distances keep two decimals like the estimate, and a loss uses a minus sign.'));
}

function keyCard() {
  const theme = root.dataset.theme === 'dark' ? 'dark' : 'light';
  const sw = colours === 'navy'
    ? [{ label: 'Every chart', color: 'var(--c-single)' }, { label: 'The one to look at', color: 'var(--c-hi)' }, { label: 'Last year, context', color: 'var(--base)' }]
    : colours === 'contract'
      ? [...CONTRACTS.map((c) => ({ label: c.label, color: cvar(c.key) })), { label: 'Any other chart', color: 'var(--c-single)' }, { label: 'Better', color: 'var(--c-pos)' }, { label: 'Worse', color: 'var(--c-neg)' }]
      : colours === 'eight' ? [1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({ label: `Colour ${i}`, color: `var(--c-${i})` }))
        : colours === 'calm' ? [...CONTRACTS.map((c) => ({ label: c.label, color: cvar(c.key) })), { label: 'Any other chart', color: 'var(--c-single)' }, { label: 'Better', color: 'var(--c-pos)' }, { label: 'Worse', color: 'var(--c-neg)' }]
          : [...CONTRACTS.map((c) => ({ label: `${c.label} at rest`, color: `var(--q-${c.key})` })), ...CONTRACTS.map((c) => ({ label: `${c.label} lit`, color: cvar(c.key) }))];
  const chk = h('p', { class: 'small muted', 'data-check': '' }, CHECKS[colours][theme]);
  const mo = new MutationObserver(() => { chk.textContent = CHECKS[colours][root.dataset.theme === 'dark' ? 'dark' : 'light']; });
  mo.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  return card('Colour key', COLOURS[colours].name,
    h('div', { class: 'legend', style: 'gap:8px 18px' }, ...sw.map((s) => h('span', {}, h('i', { class: 'sw', style: `background:${s.color};width:18px;height:18px;border-radius:5px` }), s.label))),
    h('p', { class: 'small' }, COLOURS[colours].line), chk);
}

function render() {
  const app = document.getElementById('app');
  const ctrls = h('div', { class: 'ctrls' },
    segmented('Colours', Object.entries(COLOURS).map(([k, v]) => ({ key: k, label: `${v.letter} · ${v.name}` })), colours, (k) => { colours = k; root.dataset.colours = k; render(); }),
    segmented('Numbers', Object.values(F.NUMBER_STYLES).map((s) => ({ key: s.key, label: s.sample })), numbers, (k) => { numbers = k; F.setNumberStyle(k); render(); }),
    themeSwitch());
  const head = h('div', { class: 'dash-head' }, h('div', {}, h('h1', {}, 'Chart colours and numbers'), h('p', { class: 'muted', style: 'margin-top:4px;max-width:70ch' }, 'The same charts in each colour set and number style. Use the switches to compare. All numbers are sample.')));
  const col = (...kids) => h('div', { class: 'span-6 grid', style: 'align-content:start' }, ...kids);
  const grid = h('div', { class: 'grid g-12' },
    h('div', { class: 'span-12' }, tiles()),
    h('div', { class: 'span-8 grid' }, monthlyCard()),
    h('div', { class: 'span-4 grid' }, keyCard()),
    col(tceCard(), cargoCard(), mixCard()),
    col(chartererCard(), resultCard()),
    h('div', { class: 'span-12 grid' }, rulesCard()));
  app.replaceChildren(h('div', { class: 'dash' }, h('div', { class: 'mock-note' }, h('span', {}, h('b', {}, 'C2 · Colours and numbers. '), 'Pick a colour set and a number style.'), ctrls), head, grid));
  window.__ready = true;
}
render();
