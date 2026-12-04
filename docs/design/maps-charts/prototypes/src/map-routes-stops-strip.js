// M3 option D: stops timeline. Under the map, each route is a straight line of its port stops with dates, drawn
// to one shared distance scale, like the Voyage Status port rotation. Hovering a stop in the strip highlights it
// on the map, and the other way round.
import {
  params, T, routes, markReady, mountChrome, pointAt, passagesOn, esc, fmtNm, fmtWhen, toHour, SAMPLE_TAG, DART_D,
} from './map-markers-kit.js';
import { routesMap, addCasedLine, htmlMarker, routeColor, routeLegendRows } from './map-routes-kit.js';
import './map-routes-stops-strip.css';

const { style } = params();
const t = T[style];
const SCALE_NM = 3000;
const pct = (nm) => `${((nm / SCALE_NM) * 100).toFixed(2)}%`;
const bare = (name) => name.replace(/\s*\([A-Z]{3}\)$/, '');

document.getElementById('map').classList.add('rd-with-strip');
mountChrome({
  decision: 'M3 Route lines',
  option: 'D',
  name: 'Stops timeline',
  sentence: 'Each route as a line of port stops with dates under the map, on one distance scale. Hover a stop to find it.',
  corner: 'right',
  legend: `${routeLegendRows(t)}
    <div class="kit-row"><svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.5" fill="${t.ink}" stroke="${t.halo}" stroke-width="1.5"/><text x="10" y="14" text-anchor="middle" font-size="11" font-weight="700" fill="${t.halo}" font-family="Inter, sans-serif">1</text></svg>Port stop, numbered in order on each route</div>
    <div class="kit-row" style="color:var(--muted)">In the strip, the strong line is sailed and the pale line is still to sail.</div>`,
  sample: 'Every date and the vessel position on CRANE. Estimate 39 dates assume a sample departure and speed.',
});

// Dates per route. Estimate: sample departure + distance / sample speed. CRANE: the fleet sample clock.
const lanes = routes.map((r) => {
  const at = (nm) => toHour(r.sample.departMs + (nm / r.sample.speedKn) * 3600e3);
  const isPlan = r.kind === 'estimate';
  const sailedNm = isPlan ? 0 : r.nm * r.sample.frac;
  return {
    r,
    color: routeColor(t, r),
    isPlan,
    sailedNm,
    stops: [
      { n: 1, name: r.from, full: r.fromFull, nm: 0, when: at(0), verb: isPlan ? 'Departs' : 'Sailed', p: r.pts[0] },
      { n: 2, name: r.to, full: r.toFull, nm: r.nm, when: r.sample.etaMs, verb: isPlan ? 'Arrives' : 'ETA', p: r.pts.at(-1) },
    ],
    passages: passagesOn(r).map((p) => ({ ...p, when: at(p.alongNm), passed: p.alongNm < sailedNm })),
  };
});

const strip = document.createElement('section');
strip.className = 'rd-strip';
strip.innerHTML = `
  <div class="rd-head"><h2>Port stops</h2><span>Both routes on one distance scale. Times in UTC. Every date here is a sample value.</span></div>
  ${lanes.map((l) => `
    <div class="rd-lane" data-route="${l.r.id}" style="--c:${l.color}">
      <div class="rd-id">
        <b>${esc(l.r.title)}</b>
        <span>${fmtNm(l.r.nm)}, ${l.isPlan ? 'planned, not started' : `${fmtNm(l.sailedNm)} sailed`}</span>
      </div>
      <div class="rd-track">
        <div class="rd-rail" style="width:${pct(l.r.nm)}"></div>
        ${l.isPlan ? '' : `<div class="rd-done" style="width:${pct(l.sailedNm)}"></div>`}
        ${l.stops.map((s, i) => `
          <div class="rd-stop ${i ? 'rd-last' : 'rd-first'}" style="left:${pct(s.nm)}" data-stop="${l.r.id}-${s.n}" tabindex="0">
            <i>${s.n}</i>
            <div class="rd-stop-label"><b title="${esc(s.full)}">${esc(s.name)}</b><span>${s.verb} ${fmtWhen(s.when)}${SAMPLE_TAG}</span></div>
          </div>`).join('')}
        ${l.passages.map((p, i) => `
          <div class="rd-pass ${i % 2 ? 'rd-row2' : ''} ${p.alongNm / l.r.nm > 0.85 ? 'rd-right' : ''}" style="left:${pct(p.alongNm)}">
            <i></i><span><b>${esc(p.name)}</b> ${fmtNm(p.alongNm)}, ${p.passed ? 'passed ' : ''}${fmtWhen(p.when).split(',')[0]}</span>
          </div>`).join('')}
        ${l.isPlan ? '' : `
          <div class="rd-now" style="left:${pct(l.sailedNm)}">
            <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true" style="transform:rotate(90deg)"><path d="${DART_D}" fill="${l.color}" stroke="${t.halo}" stroke-width="2" stroke-linejoin="round"/></svg>
            <span>Now, ${fmtNm(l.r.nm - l.sailedNm)} to go${SAMPLE_TAG}</span>
          </div>`}
      </div>
    </div>`).join('')}
  <div class="rd-scale"><div class="rd-id"></div><div class="rd-ticks">${[0, 500, 1000, 1500, 2000, 2500, 3000].map((n) => `<span style="left:${pct(n)}">${n.toLocaleString('en-US')}${n === 3000 ? ' NM' : ''}</span>`).join('')}</div></div>`;
document.body.appendChild(strip);

const { map, ready } = routesMap({ style, padding: { top: 50, bottom: 40, left: 60, right: 380 } });

ready.then(() => {
  for (const l of lanes) addCasedLine(map, `route-${l.r.id}`, l.r.pts, l.color, t, { width: 3.5 });
  const mapStops = {};
  for (const l of lanes) {
    for (const s of l.stops) {
      const side = s.name === 'Kandla (IND)' || s.name === 'Paradip (IND)' ? 'w' : 'e';
      const el = htmlMarker(map, s.p, `<i>${s.n}</i><span class="rd-port rd-${side}" title="${esc(s.full)}">${esc(bare(s.name))}</span>`, 'rd-mapstop');
      el.style.setProperty('--c', l.color);
      el.dataset.stop = `${l.r.id}-${s.n}`;
      mapStops[el.dataset.stop] = el;
    }
    if (!l.isPlan) {
      const pos = pointAt(l.r.pts, l.r.sample.frac);
      htmlMarker(map, pos, `<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" style="transform:rotate(${Math.round(pos.heading)}deg)"><path d="${DART_D}" fill="${l.color}" stroke="${t.halo}" stroke-width="2" stroke-linejoin="round"/></svg>`, 'rd-mapvessel');
    }
  }
  // Two-way hover link between strip stops and map stops; hovering a lane thickens its line.
  const hot = (id, on) => {
    mapStops[id]?.classList.toggle('hot', on);
    strip.querySelector(`.rd-stop[data-stop="${id}"]`)?.classList.toggle('hot', on);
  };
  for (const el of strip.querySelectorAll('.rd-stop')) {
    for (const [ev, on] of [['mouseenter', true], ['mouseleave', false], ['focus', true], ['blur', false]]) el.addEventListener(ev, () => hot(el.dataset.stop, on));
  }
  for (const el of Object.values(mapStops)) {
    el.addEventListener('mouseenter', () => hot(el.dataset.stop, true));
    el.addEventListener('mouseleave', () => hot(el.dataset.stop, false));
  }
  for (const lane of strip.querySelectorAll('.rd-lane')) {
    const id = `route-${lane.dataset.route}`;
    lane.addEventListener('mouseenter', () => map.setPaintProperty(id, 'line-width', 6));
    lane.addEventListener('mouseleave', () => map.setPaintProperty(id, 'line-width', 3.5));
  }
  markReady(map);
});
