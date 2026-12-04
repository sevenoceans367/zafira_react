// M3 option B: sailed and to go. The part already sailed is a solid line, the rest is dashed, the vessel sits
// where they meet, and a callout gives distance to go and ETA. Solid against dashed reads without colour.
import {
  params, T, routes, markReady, mountChrome, splitAt, pointAt, esc, fmtNm, fmtWhen, SAMPLE_TAG, DART_D,
} from './map-markers-kit.js';
import { routesMap, addCasedLine, addPortEnds, htmlMarker, routeColor, endsLegend } from './map-routes-kit.js';
import './map-routes-sailed-remaining.css';

const { style } = params();
const t = T[style];

// Where each callout sits relative to the vessel, so it stays off both lines.
const CALLOUT = { estimate: { anchor: 'bottom', offset: [0, -18] }, crane: { anchor: 'top-right', offset: [-14, 14] } };

mountChrome({
  decision: 'M3 Route lines',
  option: 'B',
  name: 'Sailed and to go',
  sentence: 'Solid for the part sailed, dashed for the part to go, with the vessel, distance to go and ETA.',
  corner: 'right',
  legend: `
    <div class="kit-row"><span class="sw sw-line" style="color:${t.ink}"></span>Sailed</div>
    <div class="kit-row"><span class="sw sw-dash" style="color:${t.ink}"></span>Still to sail</div>
    <div class="kit-row"><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" style="transform:rotate(90deg)"><path d="${DART_D}" fill="${t.ink}" stroke="${t.halo}" stroke-width="2"/></svg>Vessel position, pointing along its course</div>
    ${endsLegend(t)}
    <div class="kit-row" style="color:var(--muted)">Orange: Estimate 39, leg 2 (2,925 NM). Blue: CRANE, voyage DRY001 (2,333 NM).</div>`,
  sample: 'Both vessel positions, speeds and ETAs. Estimate 39 is a plan, so its vessel is a sample vessel.',
});

const { map, ready } = routesMap({ style });

ready.then(() => {
  for (const r of routes) {
    const color = routeColor(t, r);
    const [sailed, rest] = splitAt(r.pts, r.sample.frac);
    addCasedLine(map, `rest-${r.id}`, rest, color, t, { width: 3, dash: [1.4, 1.1], casingOpacity: 0.75 });
    addCasedLine(map, `sailed-${r.id}`, sailed, color, t, { width: 4.5 });
  }
  for (const r of routes) {
    const color = routeColor(t, r);
    addPortEnds(map, r, t);
    const pos = pointAt(r.pts, r.sample.frac);
    const sailedNm = r.nm * r.sample.frac;
    const toGoNm = r.nm - sailedNm;
    const isPlan = r.kind === 'estimate';
    // Sample ETA: departure + route length / sample speed (estimate); the fleet sample clock (CRANE).
    const etaMs = r.sample.etaMs;
    htmlMarker(map, pos, `<svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true" style="transform:rotate(${Math.round(pos.heading)}deg)"><path d="${DART_D}" fill="${color}" stroke="${t.halo}" stroke-width="2" stroke-linejoin="round"/></svg>`, 'rb-vessel');
    const c = CALLOUT[r.id];
    htmlMarker(map, pos, `
      <div class="rb-who">${isPlan ? 'Sample vessel on Estimate 39' : esc(r.short)}</div>
      <div class="rb-togo"><b>${fmtNm(toGoNm)}</b> to go ${SAMPLE_TAG}</div>
      <div class="rb-eta">ETA ${esc(r.to)} <b>${fmtWhen(etaMs)} UTC</b></div>
      <div class="rb-meta">${fmtNm(sailedNm)} sailed of ${fmtNm(r.nm)}, ${r.sample.speedKn.toFixed(1)} kn</div>`,
    'rb-callout', c.anchor, c.offset).style.setProperty('--c', color);
  }
  markReady(map);
});
