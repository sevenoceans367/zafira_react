// Pulls the real data the map prototypes draw: the in-ops fleet and its declared legs,
// plus the Mumbai -> Aqaba route from the Spot Estimate route modal (estimate 39, leg 2).
//
// Usage (from the repo root; needs backend/node_modules and a clone DB):
//   node docs/design/maps-charts/prototypes/scripts/snapshot-data.mjs --db-port 13337 --db-name zafira
//
// Reads only. Calls SeaMetrix through the same backend services the app uses.
// Both ports of the estimate leg already carry UN/LOCODE codes, so the port-code refresh in
// portDistanceService does not write to port_master.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, cur, i, all) => {
    if (cur.startsWith('--')) acc.push([cur.slice(2), all[i + 1]]);
    return acc;
  }, []),
);
process.env.DB_HOST = '127.0.0.1';
process.env.DB_PORT = String(args['db-port'] || 13337);
process.env.DB_USER = args['db-user'] || 'root';
process.env.DB_PASSWORD = '';
process.env.DB_NAME = args['db-name'] || 'zafira';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../../../../..');
const svc = (p) => import(pathToFileURL(path.join(repo, 'backend/src', p)).href);

// Same app context the API gets from backend/.env (module, company, user). The DB_* values
// set above win, because dotenv never overrides variables that are already set.
const dotenv = await import(pathToFileURL(path.join(repo, 'backend/node_modules/dotenv/lib/main.js')).href);
(dotenv.default ?? dotenv).config({ path: path.join(repo, 'backend/.env') });

const { getPool } = await svc('db.js');
const pool = getPool();
const [[identity]] = await pool.query('SELECT @@port AS port, DATABASE() AS db');
if (Number(identity.port) === 3306) throw new Error('Refusing to read the shared 3306 database.');
console.log('DB', identity);

const { fetchFleetOverlay } = await svc('services/liveVesselMapFleetService.js');
const { fetchDeclaredVoyageRoute } = await svc('services/liveVesselMapRouteService.js');
const { fetchPortToPortDistance } = await svc('services/portDistanceService.js');

const overlay = await fetchFleetOverlay({});
const fleet = (overlay.vessels || []).map((v) => ({
  name: v.ShipName,
  imo: v.ImoNumber,
  contract: v.commercial?.contract || v.fleetKind || '',
  vesselType: v.commercial?.vesselType || '',
  voyageNo: v.fleetVoyageNo || '',
  cargo: v.commercial?.cargo || '',
  from: v.commercial?.legFrom || v.OriginDeclared || '',
  to: v.commercial?.legTo || v.DestDeclared || '',
  positionApprox: Boolean(v.fleetPositionApprox),
}));
console.log('fleet', fleet.length);

const legs = [];
for (const v of fleet) {
  if (!v.from || !v.to) continue;
  try {
    const r = await fetchDeclaredVoyageRoute({ origin: v.from, destination: v.to });
    legs.push({ vessel: v.name, origin: r.origin, destination: r.destination, nm: r.totalDistanceNm, waypoints: r.waypoints });
    console.log('route OK ', v.name, r.origin, '->', r.destination, r.totalDistanceNm, 'nm', r.waypoints.length, 'pts');
  } catch (e) {
    console.log('route FAIL', v.name, v.from, '->', v.to, e.message);
  }
}

const [[leg]] = await pool.query(
  `SELECT s.FROM_PORT, s.TO_PORT, pf.PortName fromName, pt.PortName toName
   FROM freight_cost_estimete_slave1 s
   JOIN port_master pf ON pf.PortId = s.FROM_PORT
   JOIN port_master pt ON pt.PortId = s.TO_PORT
   WHERE s.FCAID = 39 AND pt.PortCode = 'JOAQB' LIMIT 1`,
);
const est = await fetchPortToPortDistance({ startPortId: leg.FROM_PORT, endPortId: leg.TO_PORT });
const estimateRoute = {
  label: 'Estimate 39, leg 2',
  origin: leg.fromName,
  destination: leg.toName,
  nm: est.totalDistance,
  secaNm: est.secaDistance ?? est.totalSecaDistance ?? null,
  canals: est.canals || est.detectedCanals || [],
  waypoints: est.waypoints,
};
console.log('estimate route', estimateRoute.origin, '->', estimateRoute.destination, estimateRoute.nm, 'nm', estimateRoute.waypoints.length, 'pts');

const out = path.join(here, '../data/maps.json');
fs.writeFileSync(out, JSON.stringify({ capturedAt: new Date().toISOString(), source: `clone ${identity.port}/${identity.db} + SeaMetrix`, fleet, legs, estimateRoute }, null, 1));
console.log('wrote', out);
await pool.end();
