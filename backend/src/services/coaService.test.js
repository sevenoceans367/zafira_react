import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { dbConfig } from '../config.js';
import { getPool } from '../db.js';
import { dbMoveVoyageToHistory, dbMoveVoyageToPostOps, dbSendCoaVoyageToOps } from './coaDb.js';
import {
  cancelCoa,
  createCargoRelet,
  createCoa,
  getCoaLookups,
  getCoaNominations,
  listCargoRelets,
  listCoaOpsVoyages,
  listRunningCoas,
  moveVoyageToPostOps,
} from './coaService.js';

describe('coaService mock lifecycle', () => {
  it('returns COA lookups in mock mode', async () => {
    const lookups = await getCoaLookups();
    assert.ok(lookups.nextCoaId);
    assert.ok(Array.isArray(lookups.routes));
    assert.ok(Array.isArray(lookups.vesselTypes));
  });

  it('lists running COAs with pagination metadata', async () => {
    const data = await listRunningCoas({ selBType: '3', page: 1, pageSize: 10, status: '1' });
    assert.equal(data.page, 1);
    assert.ok(data.recordsTotal >= 1);
    assert.equal(data.records[0].status, 'Active');
    assert.ok(data.records[0].coaId);
  });

  it('creates and cancels a COA in mock mode', async () => {
    const created = await createCoa({
      coaIdentity: 'COA-TEST',
      coaNo: '2026/99',
      businessTypeId: '3',
    });
    assert.equal(created.msg, 0);
    assert.ok(created.coaId);

    const cancelled = await cancelCoa(created.coaId, 'test cancel');
    assert.equal(cancelled.msg, 0);
  });

  it('returns nominations for voyages and relets', async () => {
    const data = await getCoaNominations(1);
    assert.ok(data.coaLabel);
    assert.ok(Array.isArray(data.voyages));
    assert.ok(Array.isArray(data.relets));
  });

  it('lists cargo relets and supports create', async () => {
    const list = await listCargoRelets({ selBType: '3', page: 1, pageSize: 10 });
    assert.ok(list.records.length >= 1);
    const created = await createCargoRelet({ coaId: '1', reletNo: 'CR-TEST', updateStatus: '1' });
    assert.equal(created.msg, 0);
    assert.ok(created.fcaId);
  });

  it('filters ops voyages by In Ops vs Post Ops status', async () => {
    const inOps = await listCoaOpsVoyages({ status: '1', page: 1 });
    assert.equal(inOps.records[0].statusCode, 1);
    assert.equal(inOps.records[0].canMoveToPostOps, true);
    assert.equal(inOps.records[0].status, 'In Ops');

    const postOps = await listCoaOpsVoyages({ status: '2', page: 1 });
    assert.equal(postOps.records[0].statusCode, 2);
    assert.equal(postOps.records[0].canMoveToPostOps, false);
    assert.equal(postOps.records[0].status, 'Post Ops');
  });

  it('moves voyage to post ops in mock mode', async () => {
    const result = await moveVoyageToPostOps(501);
    assert.equal(result.msg, 0);
  });
});

describe('COA Ops transaction failures', () => {
  for (const [move, table] of [
    [dbMoveVoyageToPostOps, 'recent_work_master'],
    [dbMoveVoyageToHistory, 'generate_agency_letter'],
  ]) {
    it(`rolls back the status change when ${table} fails`, async (t) => {
      const originalDatabase = dbConfig.database;
      dbConfig.database = 'coa-test';
      t.after(() => { dbConfig.database = originalDatabase; });

      const calls = [];
      const failure = new Error('Database query failed.');
      const connection = {
        async beginTransaction() { calls.push('begin'); },
        async query(sql) {
          if (sql.includes(table)) throw failure;
          assert.match(sql, /^UPDATE freight_cost_estimate_compare/);
          calls.push('update');
          return [{ affectedRows: 1 }];
        },
        async commit() { calls.push('commit'); },
        async rollback() { calls.push('rollback'); },
        release() { calls.push('release'); },
      };
      const pool = getPool();
      t.mock.method(pool, 'getConnection', async () => connection);
      t.mock.method(pool, 'query', async () => assert.fail('Expected a transaction connection.'));

      await assert.rejects(move(501), (error) => error === failure);
      assert.deepEqual(calls, ['begin', 'update', 'rollback', 'release']);
    });
  }
});

describe('Shipment Details Send to Ops on a draft COA voyage', () => {
  // Answers each query of the send in order; `overrides` replaces rows for one step.
  function fakeConnection(t, overrides = {}) {
    const originalDatabase = dbConfig.database;
    dbConfig.database = 'coa-test';
    t.after(() => { dbConfig.database = originalDatabase; });

    const calls = [];
    const rows = {
      voyage: { COAID: 7, COMID: null },
      coa: { STATUS: 1 },
      operator: { LOGINID: 42 },
      ...overrides,
    };
    const connection = {
      async beginTransaction() { calls.push('begin'); },
      async query(sql, params) {
        if (/FROM freight_cost_estimete_master[\s\S]*FOR UPDATE/.test(sql)) return [[rows.voyage].filter(Boolean)];
        if (/FROM coa_master[\s\S]*FOR UPDATE/.test(sql)) return [[rows.coa].filter(Boolean)];
        if (/SET COAID = \?/.test(sql)) { calls.push('link'); return [{ affectedRows: 1 }]; }
        if (/FROM login/.test(sql)) return [[rows.operator].filter(Boolean)];
        if (/MAX\(MESSAGE_NO\)/.test(sql)) return [[{ MESSAGE_NO: 5 }]];
        if (/^INSERT INTO freight_cost_estimate_compare/.test(sql)) {
          calls.push({ insert: params });
          return [{ insertId: 900 }];
        }
        if (/SET COMID = \?, FIXED = 1/.test(sql)) { calls.push({ fix: params }); return [{ affectedRows: 1 }]; }
        return assert.fail(`Unexpected query: ${sql}`);
      },
      async commit() { calls.push('commit'); },
      async rollback() { calls.push('rollback'); },
      release() { calls.push('release'); },
    };
    const pool = getPool();
    t.mock.method(pool, 'getConnection', async () => connection);
    t.mock.method(pool, 'query', async () => assert.fail('Expected a transaction connection.'));
    return calls;
  }

  it('creates the COA compare row with the operator and fixes the voyage', async (t) => {
    const calls = fakeConnection(t);
    const result = await dbSendCoaVoyageToOps('7', '55', '42');
    assert.deepEqual(result, { msg: 0, id: '55', sentToOps: true });
    const insert = calls.find((call) => call.insert).insert;
    // FCAID, FINAL_ID, MESSAGE_NO, USERID, MESSAGE, MODULEID, MCOMPANYID, COAAID, OPERATOR
    assert.equal(insert[0], '55');
    assert.equal(insert[2], '005');
    assert.equal(insert[7], 7);
    assert.equal(insert[8], '42');
    assert.deepEqual(calls.find((call) => call.fix).fix, [900, '55']);
    assert.deepEqual(calls.slice(-2), ['commit', 'release']);
  });

  for (const [name, overrides, status, message] of [
    ['a voyage already in Ops', { voyage: { COAID: 7, COMID: 31 } }, 400, 'This voyage has already been sent to Ops.'],
    ['a voyage of another COA', { voyage: { COAID: 8, COMID: null } }, 404, 'Voyage not found for this COA.'],
    ['a voyage that does not exist', { voyage: null }, 404, 'Voyage not found for this COA.'],
    ['a cancelled COA', { coa: { STATUS: 2 } }, 400, 'This COA is cancelled.'],
    ['an unknown operator', { operator: null }, 400, 'Please select operator before send to ops.'],
  ]) {
    it(`refuses ${name} and rolls back`, async (t) => {
      const calls = fakeConnection(t, overrides);
      await assert.rejects(
        dbSendCoaVoyageToOps('7', '55', '42'),
        (error) => error.status === status && error.message === message,
      );
      assert.equal(calls.some((call) => call.insert), false);
      assert.deepEqual(calls.slice(-2), ['rollback', 'release']);
    });
  }

  it('refuses an empty operator', async (t) => {
    const calls = fakeConnection(t);
    await assert.rejects(dbSendCoaVoyageToOps('7', '55', ''), (error) => error.status === 400);
    assert.equal(calls.some((call) => call.insert), false);
  });
});
