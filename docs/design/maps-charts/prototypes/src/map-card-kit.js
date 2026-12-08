// Shared kit for the M6 (vessel card) round 1 pages: the fleet map on the chosen look, the three fleet vessels from
// data/maps.json with PR #99's marks, the selected vessel's route (sailed solid, to go dashed) and the vessel facts
// V5 has today. Every value is tagged: real (from the clone or data/maps.json), sample, or "Not in V5 yet".
import {
  themedMap, markReady, casedLine, removeLine, portEnds, boundsOf, fleetMarker, addMarket, mapTip, splitAt, pointAt,
  esc, SAMPLE_TAG, SAMPLE_NOW, MARKS,
} from './map-distance-kit.js';
import { fleet as kitFleet, market } from './map-markers-kit.js';
import './map-card-kit.css';

export const NOT_V5 = '<span class="dk-notv5" title="V5 does not have this value yet">Not in V5 yet</span>';
export const S = (html) => `${html}${SAMPLE_TAG}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const fmtNm0 = (n) => `${Math.round(n).toLocaleString('en-US')} NM`;
export const money = (n) => `${n < 0 ? '-' : ''}$${Math.abs(n).toLocaleString('en-US')}`;
export function age(ms) {
  const min = Math.round((SAMPLE_NOW - ms) / 60000);
  return min < 60 ? `${min} min ago` : `${Math.floor(min / 60)} h ${min % 60} min ago`;
}
export const when = (ms) => { const d = new Date(ms); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC`; };

// Commercial values. POLYAIGOS's come from the V5 Full Details panel on clone 13337 (baseline/live-map-details.png).
// The test data has no commercial values for CRANE and OCEAN CHARM beyond voyage, contract and leg, so V5 would
// show them empty; TCE and P&L are sample for all three, because the clone has none.
const COMMERCIAL = {
  POLYAIGOS: { laycan: '23 Jul 2026', passageFrom: 'Lalang Terminal', freight: '1,225,000', charterer: 'MEGATUGS GREECE', owner: 'Ocean Able Shipping Limited', tce: 11840, pnl: 96310, agents: [] },
  CRANE: { laycan: '', passageFrom: '', freight: '', charterer: '', owner: '', tce: 9420, pnl: -12650, agents: [] },
  'OCEAN CHARM': { laycan: '', passageFrom: '', freight: '', charterer: '', owner: '', tce: 14105, pnl: 48770, agents: [] },
};
// AIS values: no AIS feed on the test stack, so all of these are sample.
const AIS = {
  POLYAIGOS: { nav: 'Under way using engine', posMs: SAMPLE_NOW - 38 * 60000, draught: '11.4 m', flag: 'Liberia' },
  CRANE: { nav: 'Under way using engine', posMs: SAMPLE_NOW - 2 * 3600e3 - 10 * 60000, draught: '9.8 m', flag: 'Marshall Islands' },
  'OCEAN CHARM': { nav: 'Under way using engine', posMs: SAMPLE_NOW - 6 * 3600e3 - 25 * 60000, draught: '8.1 m', flag: 'Panama' },
};
const short = (p) => p.replace(/ \([A-Z]{3}\)$/, '').replace(/ \(Offshore Terminal\)/, '');

export const vessels = kitFleet.map((f) => ({
  ...f,
  ...COMMERCIAL[f.name],
  ...AIS[f.name],
  motion: 'underway',
  legFrom: short(f.from), legTo: short(f.to),
  course: Math.round(f.heading),
}));
export const byName = (n) => vessels.find((v) => v.name === n);
export { market };

/** All three fleet vessels plus the sample market vessels in view. */
export const FLEET_BOUNDS = [[26, 2], [113, 46]];

/** Map with the fleet. Returns { map, markers, tip, showRoute(v), clearRoute() }. */
export async function fleetMap({ container, style, onSelect, onHover, bounds = FLEET_BOUNDS, padding = 60, names = true }) {
  const m = MARKS[style];
  const map = await themedMap({ container, style, bounds, padding });
  addMarket(map, m, market);
  const tip = mapTip(map.getContainer());
  const markers = {};
  for (const v of vessels) {
    const mk = fleetMarker(map, v, m, { onClick: (vv) => onSelect?.(vv), name: names });
    const btn = mk.el.querySelector('button');
    btn.setAttribute('aria-label', `${v.name}, ${v.contract}, ${v.legFrom} to ${v.legTo}. Open the card.`);
    btn.addEventListener('mouseenter', () => onHover?.(v, true));
    btn.addEventListener('mouseleave', () => onHover?.(v, false));
    btn.addEventListener('focus', () => onHover?.(v, true));
    btn.addEventListener('blur', () => onHover?.(v, false));
    markers[v.name] = mk;
  }
  let ends = [];
  const api = {
    map, markers, tip, m,
    /** Draws the vessel's leg: solid for the part sailed, dashed for the part to go, ring and square at the ports. */
    showRoute(v, { fit = false, pad = 80 } = {}) {
      const [sailed, rest] = splitAt(v.pts, v.frac);
      casedLine(map, 'rt-rest', rest, m.leg, m, { width: 3, dash: [1.4, 1.1] });
      casedLine(map, 'rt-sailed', sailed, m.leg, m, { width: 4 });
      ends.forEach((e) => e.remove());
      ends = portEnds(map, v.pts, v.legFrom, v.legTo, m.leg, { fromSide: v.name === 'OCEAN CHARM' ? 'w' : 'e', toSide: v.name === 'POLYAIGOS' ? 'w' : 'e' });
      for (const [n, mk] of Object.entries(markers)) mk.setSelected(n === v.name);
      if (fit) map.fitBounds(boundsOf(v.pts), { padding: pad, duration: 700, maxZoom: 6 });
    },
    clearRoute() {
      removeLine(map, 'rt-rest'); removeLine(map, 'rt-sailed');
      ends.forEach((e) => e.remove()); ends = [];
      for (const mk of Object.values(markers)) mk.setSelected(false);
    },
  };
  return api;
}
export { markReady, pointAt, esc, boundsOf, MARKS, SAMPLE_TAG };

/** Hover tooltip text for a fleet vessel (fields V5 has: name, contract, leg; speed is AIS). */
export const hoverTip = (v) => `${esc(v.name)}<small>${esc(v.contract)}. ${esc(v.legFrom)} to ${esc(v.legTo)}. ${v.speedKn.toFixed(1)} kn</small>`;

/** Progress bar with sailed and to go. Position is sample, so the numbers are tagged. */
export function progress(v, { compact = false } = {}) {
  const pct = Math.round(v.frac * 100);
  return `
    <div class="ck-prog${compact ? ' is-compact' : ''}">
      <div class="ck-prog-ports"><span><i class="ck-ring"></i>${esc(v.legFrom)}</span><span>${esc(v.legTo)}<i class="ck-square"></i></span></div>
      <div class="ck-bar" role="img" aria-label="${pct}% of the leg sailed"><b style="width:${pct}%"></b><i style="left:${pct}%"></i></div>
      <div class="ck-prog-nums tnum"><span>${fmtNm0(v.sailedNm)} sailed</span><span>${fmtNm0(v.toGoNm)} to go ${SAMPLE_TAG}</span></div>
    </div>`;
}

/** A value or V5's empty state for it. */
export const val = (x, empty = 'Not entered') => (x ? esc(x) : `<span class="ck-empty">${empty}</span>`);
export const tone = (n) => (n >= 0 ? 'pos' : 'neg');

/** Facts row: speed, course, position age (AIS, sample on the test stack). */
export const nowFacts = (v, { head = true } = {}) => `
  ${head ? `<div class="ck-gh"><span>Now, from AIS</span>${SAMPLE_TAG}</div>` : ''}
  <dl class="ck-facts">
    <div><dt>Speed</dt><dd>${v.speedKn.toFixed(1)} kn</dd></div>
    <div><dt>Course</dt><dd>${v.course}&deg;</dd></div>
    <div><dt>Position</dt><dd>${age(v.posMs)}</dd></div>
  </dl>`;
export const moneyBlock = (v, { head = true } = {}) => `
  ${head ? `<div class="ck-gh"><span>Voyage result</span>${SAMPLE_TAG}</div>` : ''}
  <div class="ck-money">
    <div class="${tone(v.tce)}"><span>TCE</span><b>${money(v.tce)}</b></div>
    <div class="${tone(v.pnl)}"><span>P&amp;L</span><b>${money(v.pnl)}</b></div>
  </div>`;
/** Every Full Details value V5 has, in V5's groups. */
export const detailsRows = (v) => ({
  voyage: `<dl class="ck-rows">
    <div><dt>Voyage no.</dt><dd>${val(v.voyageNo)}</dd></div>
    <div><dt>Cargo</dt><dd>${val(v.cargo)}</dd></div>
    <div><dt>Laycan</dt><dd>${val(v.laycan)}</dd></div>
    <div><dt>Passage</dt><dd>${v.passageFrom ? `${esc(v.passageFrom)} to ` : ''}${esc(v.legFrom)} to ${esc(v.legTo)}</dd></div></dl>`,
  commercial: `<dl class="ck-rows">
    <div><dt>Contract</dt><dd>${esc(v.contract)}</dd></div>
    <div><dt>Freight</dt><dd>${val(v.freight)}</dd></div>
    <div><dt>Charterer</dt><dd>${val(v.charterer)}</dd></div>
    <div><dt>Owner</dt><dd>${val(v.owner)}</dd></div></dl>`,
  ais: `<dl class="ck-rows">
    <div><dt>Status</dt><dd>${S(esc(v.nav))}</dd></div>
    <div><dt>Last position</dt><dd>${S(`${when(v.posMs)}, ${age(v.posMs)}`)}</dd></div>
    <div><dt>Draught</dt><dd>${S(esc(v.draught))}</dd></div>
    <div><dt>Flag</dt><dd>${S(esc(v.flag))}</dd></div>
    <div><dt>IMO</dt><dd>${esc(v.imo)}</dd></div></dl>`,
  agents: v.agents.length ? '' : '<p class="ck-none">No agent or broker on file for this voyage.</p>',
});
