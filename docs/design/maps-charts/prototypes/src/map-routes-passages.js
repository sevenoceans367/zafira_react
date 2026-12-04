// M3 option C: direction and passages. Arrows repeat along each line in the direction of travel, and every
// canal, strait or cape the route passes gets a callout with its name and how far along the route it is.
import { params, T, routes, markReady, mountChrome, passagesOn, addIcon, esc, fmtNm } from './map-markers-kit.js';
import { routesMap, addCasedLine, addPortEnds, htmlMarker, routeColor, routeLegendRows, endsLegend } from './map-routes-kit.js';
import './map-routes-passages.css';

const { style } = params();
const t = T[style];

const chevronSvg = (c) => `<svg width="22" height="14" viewBox="0 0 22 14" aria-hidden="true"><path d="M1 7H21" stroke="${c}" stroke-width="3"/><path d="M8 2.5 13.5 7 8 11.5" fill="none" stroke="${t.halo}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M8 2.5 13.5 7 8 11.5" fill="none" stroke="${c}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const found = routes.map((r) => ({ r, list: passagesOn(r) }));

mountChrome({
  decision: 'M3 Route lines',
  option: 'C',
  name: 'Direction and passages',
  sentence: 'Arrows along the line show the direction of travel. Callouts name the canals, straits and capes on the way.',
  corner: 'right',
  legend: `${routeLegendRows(t)}
    <div class="kit-row">${chevronSvg(t.ink)}Direction of travel</div>
    <div class="kit-row"><svg width="22" height="14" viewBox="0 0 22 14" aria-hidden="true"><rect x="6" y="2" width="10" height="10" transform="rotate(45 11 7)" fill="${t.surface}" stroke="${t.ink}" stroke-width="2"/></svg>Passage, with distance from the start port</div>
    ${endsLegend(t)}
    <div class="kit-row" style="color:var(--muted)">Passages are found by distance: the route comes within 40 NM of a named strait, canal or cape.</div>`,
  sample: 'None on this page. Routes and distances are real; passage names come from a fixed list.',
});

const { map, ready } = routesMap({ style });

ready.then(() => {
  for (const r of routes) {
    const color = routeColor(t, r);
    addCasedLine(map, `route-${r.id}`, r.pts, color, t, { width: 3 });
    // Chevron icon, drawn pointing along +x; line placement turns it to follow the line direction.
    addIcon(map, `chev-${r.id}`, 16, 16, (ctx) => {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(5, 3);
      ctx.lineTo(11, 8);
      ctx.lineTo(5, 13);
      ctx.strokeStyle = t.halo;
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.4;
      ctx.stroke();
    });
    map.addLayer({
      id: `arrows-${r.id}`, type: 'symbol', source: `route-${r.id}`,
      layout: {
        'symbol-placement': 'line', 'symbol-spacing': 70, 'icon-image': `chev-${r.id}`, 'icon-size': 1,
        'icon-allow-overlap': true, 'icon-ignore-placement': true, 'icon-rotation-alignment': 'map', 'icon-keep-upright': false,
      },
    });
  }
  for (const { r, list } of found) {
    const color = routeColor(t, r);
    addPortEnds(map, r, t);
    for (const p of list) {
      htmlMarker(map, p.hit, `
        <i class="rc-diamond"></i><span class="rc-lead"></span>
        <div class="rc-label"><b>${esc(p.name)}</b><span>${esc(p.kind)}, ${fmtNm(p.alongNm)} from ${esc(r.from.replace(/\s*\([A-Z]{3}\)$/, ''))}</span></div>`,
      `rc-pass rc-${p.side}`).style.setProperty('--c', color);
    }
  }
  window.__passages = found.map(({ r, list }) => ({ route: r.title, passages: list.map((p) => ({ name: p.name, offNm: +p.hit.distNm.toFixed(1), alongNm: Math.round(p.alongNm) })) }));
  markReady(map);
});
