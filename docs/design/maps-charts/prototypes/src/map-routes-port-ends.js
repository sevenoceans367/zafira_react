// M3 option A: one solid line per route, with clear start and end marks, port names and the route distance
// in a label on the line. Nothing about progress or direction beyond the end marks.
import { params, T, routes, markReady, mountChrome, pointAt, esc, fmtNm } from './map-markers-kit.js';
import { routesMap, addCasedLine, addPortEnds, htmlMarker, routeColor, routeLegendRows, endsLegend } from './map-routes-kit.js';
import './map-routes-port-ends.css';

const { style } = params();
const t = T[style];

mountChrome({
  decision: 'M3 Route lines',
  option: 'A',
  name: 'Line with port ends',
  sentence: 'A solid line with a clear start and end, port names, and the distance on the line.',
  corner: 'right',
  legend: `${routeLegendRows(t)}${endsLegend(t)}`,
  sample: 'None on this page. Routes, ports and distances are real (test stack).',
});

const { map, ready } = routesMap({ style });

ready.then(() => {
  for (const r of routes) addCasedLine(map, `route-${r.id}`, r.pts, routeColor(t, r), t, { width: 3.5 });
  for (const r of routes) {
    addPortEnds(map, r, t, { look: 'pill' });
    // On a straight open-water stretch, so the label does not hide a turn in the route.
    const mid = pointAt(r.pts, r.labelAt);
    htmlMarker(map, mid, `<b>${fmtNm(r.nm)}</b><span>${esc(r.short)}</span>`, 'ra-dist', 'center').style.setProperty('--c', routeColor(t, r));
  }
  markReady(map);
});
