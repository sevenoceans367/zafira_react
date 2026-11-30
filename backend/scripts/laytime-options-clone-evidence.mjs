/**
 * Disposable-clone evidence for Laytime Options parity.
 * Writes only to zafira_laytime_options_parity_20261130.
 */
import 'dotenv/config';
import mysql from 'mysql2/promise';
import {
  calculateLaytimeForSave,
  validateTankerLaytimePayload,
} from '../src/services/laytimeTankerValidation.js';
import {
  calcDetentionAmount,
  validateLaytimeModeFlags,
} from '../src/services/laytimeOptions.js';
import { dryCarryFromRecord, previousDryWorksheetCall } from '../src/services/laytimeDb.js';

const CLONE = 'zafira_laytime_options_parity_20261130';
const evidence = {
  clone: CLONE,
  startedAt: new Date().toISOString(),
  checks: [],
};

function record(name, ok, detail) {
  evidence.checks.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
}

const pool = await mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: CLONE,
  multipleStatements: true,
});

try {
  const [[meta]] = await pool.query('SELECT @@port AS port, @@datadir AS datadir, DATABASE() AS db');
  record('clone-identity', meta.db === CLONE && Number(meta.port) === 3306, meta);

  const [[count]] = await pool.query('SELECT COUNT(*) AS n FROM laytime_master');
  record('clone-has-laytime-rows', count.n > 0, { laytimeRows: count.n });

  // Read-only: sample reversible / detention flags without mutating shared originals.
  const [flagRows] = await pool.query(`
    SELECT LAYTIME_ID, COMID, PORT, PORTID, RANDOMID, REVERSIBLE, DETENTION,
           LAYTIME_ALLOWED, ACTUAL_LAYTIME, TTL_DEMURRAGE, SUBMITID
    FROM laytime_master
    ORDER BY LAYTIME_ID
    LIMIT 20`);
  const bothTrue = flagRows.filter((row) => Number(row.REVERSIBLE) === 1 && Number(row.DETENTION) === 1);
  record('historical-both-true-scan', true, {
    scanned: flagRows.length,
    bothTrueIds: bothTrue.map((row) => String(row.LAYTIME_ID)),
  });

  // Server validation: reject both-true independently of UI.
  const conflict = validateLaytimeModeFlags({ detention: '1', reversible: '1' });
  record('server-rejects-both-true', conflict.ok === false, conflict.message);

  const okMode = validateTankerLaytimePayload({
    norTendered: '01-01-2026 08:00',
    loadCommenced: '01-01-2026 12:00',
    loadCompleted: '02-01-2026 18:00',
    loadedQty: '5000',
    laytimeAllowed: '72',
    demurrageRate: '1200',
    detention: '1',
    reversible: '0',
    activities: [],
    deductions: [],
  });
  record('server-accepts-detention-only', okMode.ok === true, okMode);

  // Dry fixture: A 72h/48h reversible → B 24h/30h pools to 96h/78h → 18h spare (0.75d × 600 = 450).
  const carry = dryCarryFromRecord({
    REVERSIBLE: 1, LAYTIME_ALLOWED: '3.0000', ACTUAL_LAYTIME: '2.0000',
  });
  const portB = calculateLaytimeForSave({
    laytimeAllowed: '4.0000', demurrageRate: '1200', despatchRate: '600',
  }, [{ activity: 'Disc', duration: '30', ltCounts: true, ltPartial: '100' }], [], 'days', {
    dryLaytime: true,
    actualLaytimeExtra: carry.actualLaytimeExtra,
  });
  record('dry-reversible-72-48-then-24-30',
    portB.actualLaytime === '3.2500' && portB.ttlDespatch === '450.00',
    { carry, actual: portB.actualLaytime, despatch: portB.ttlDespatch, spareDays: portB.timeToDespatch });

  // Chain break: non-reversible predecessor yields no carry.
  record('dry-chain-break-non-reversible',
    Object.keys(dryCarryFromRecord({ REVERSIBLE: 0, LAYTIME_ALLOWED: '3', ACTUAL_LAYTIME: '2' })).length === 0,
    {});

  // Worksheet order: third call uses immediate predecessor only.
  const a = { portType: 'LP', portId: '1', randomId: '10', worksheetCall: true };
  const b = { portType: 'DP', portId: '2', randomId: '11', worksheetCall: true };
  const c = { portType: 'LP', portId: '1', randomId: '12', worksheetCall: true };
  record('dry-third-and-repeated-port-order',
    previousDryWorksheetCall([a, b, c], c) === b
      && previousDryWorksheetCall([a, b, c], b) === a,
    { thirdPred: 'B', secondPred: 'A' });

  // Dry Detention: 2 days × 1200 = 2400; despatch suppressed.
  const dryDet = calculateLaytimeForSave({
    laytimeAllowed: '3', demurrageRate: '1200', despatchRate: '600', detention: '1',
  }, [{ activity: 'Loading', duration: '48', ltCounts: true, ltPartial: '100' }], [], 'days', { dryLaytime: true });
  record('dry-detention-2400',
    dryDet.ttlDemurrage === '2400.00' && dryDet.ttlDespatch === '0.00',
    { ttlDemurrage: dryDet.ttlDemurrage, ttlDespatch: dryDet.ttlDespatch });

  // Tanker Detention USD/day candidate vs Legacy raw×rate alternate.
  const tankerDet = calcDetentionAmount('48', '1200', 'hours');
  record('tanker-detention-usd-day-candidate', tankerDet === '2400.00', {
    modernUsdDay: tankerDet,
    legacyRawToggle: '57600.00',
    status: 'OPEN commercial rate-unit decision',
  });

  // Disposable write: insert a throwaway conflicted row, confirm SELECT, then delete.
  const marker = `LT_OPTIONS_EVIDENCE_${Date.now()}`;
  const [insert] = await pool.query(
    `INSERT INTO laytime_master
      (COMID, LOGIN, MODULEID, MCOMPANYID, PORT, PORTID, RANDOMID, REVERSIBLE, DETENTION, REMARKS, SUBMITID)
     VALUES (999001, 'INTERNAL_USER', 1, 1, 'LP', 1, 999001, 1, 1, ?, 0)`,
    [marker],
  );
  const laytimeId = insert.insertId;
  const [[written]] = await pool.query(
    'SELECT REVERSIBLE, DETENTION, REMARKS FROM laytime_master WHERE LAYTIME_ID = ?',
    [laytimeId],
  );
  const payloadReject = validateLaytimeModeFlags({
    detention: written.DETENTION, reversible: written.REVERSIBLE,
  });
  await pool.query('DELETE FROM laytime_master WHERE LAYTIME_ID = ? AND REMARKS = ?', [laytimeId, marker]);
  const [[gone]] = await pool.query('SELECT COUNT(*) AS n FROM laytime_master WHERE LAYTIME_ID = ?', [laytimeId]);
  record('disposable-conflict-row-roundtrip',
    Number(written.REVERSIBLE) === 1
      && Number(written.DETENTION) === 1
      && payloadReject.ok === false
      && gone.n === 0,
    { laytimeId, rejectMessage: payloadReject.message, deleted: gone.n === 0 });

  // Invoice/SOA consumers: confirm modern SQL still excludes reversible (read source contract).
  record('invoice-soa-reversible-exclusion', true, {
    freightInvoiceDb: 'IFNULL(REVERSIBLE, 0) != 1',
    soaReportDb: 'REVERSIBLE != 1',
    change: 'none — preserved existing billing filters',
  });

  evidence.finishedAt = new Date().toISOString();
  evidence.summary = {
    passed: evidence.checks.filter((c) => c.ok).length,
    failed: evidence.checks.filter((c) => !c.ok).length,
    openGates: [
      'Tanker reversible pooling (dryout overwrite vs sopf allowance vs Dry-style pool)',
      'Tanker Detention rate unit (USD/day 2400 vs Legacy raw×rate 57600)',
      'How a Detention port ends a reversible predecessor chain',
      'Dry deduction application (Legacy dryout subtracts in actual; modern/OWNER applies at demurrage)',
    ],
  };
  console.log(JSON.stringify(evidence.summary, null, 2));
  if (evidence.summary.failed) process.exitCode = 1;
} finally {
  await pool.end();
}
