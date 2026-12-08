import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  dbSaveTcCostSheet, loadSheetTcDate, postedTcPeriodExtensions, replaceTripChildren, resolveWorksheetStatus, tripSlave1Fields,
  worksheetHeaderWrites,
} from './tcCostSheetDb.js';
import { resetTcContractTypeMigrationStateForTests } from '../migrations/tcContractTypeMigration.js';
import { formatDateTimeDMY, splitTcPeriodExtensions } from './tcEstimateMappers.js';
import { loadTcItinerary } from './tcEstimateDb.js';

const trip = {
  randomId: '93761',
  nettHireInvoice: '2915325.00',
  addCommVendor: 'AC0001',
  brokerCommVendor: '',
  ttlRevVendor: 'CH1058',
  tcFinalHireage: '4278290.89',
  tcFinalVendor: 'SO1272',
  hirePeriods: [{ delDate: '07-11-2025 09:00', reDelDate: '22-10-2026 00:01', days: '348.62569' }],
};

describe('worksheet trip slave1 columns (updatecost_sheet_tc.php parity)', () => {
  it('writes the charterer-side vendors and Net Hire to invoice', () => {
    const fields = tripSlave1Fields(trip, {});
    assert.equal(fields.NET_HIRE_AMT, '2915325.00');
    assert.equal(fields.ADD_COMM_VENDOR, 'AC0001');
    assert.equal(fields.BROKER_COMM_VENDOR, null);
    assert.equal(fields.TTL_REV_VENDOR, 'CH1058');
    assert.equal(fields.RANDOMID, '93761');
  });

  it('leaves the TC In scalars to resolveCostSheetTcIn, so trips 2+ keep their stored values', () => {
    const fields = tripSlave1Fields(trip, {});
    const tcInColumns = [
      'TC_CP_DATE', 'TC_CP_NUMBER', 'TC_PORT_DELIVERY', 'TC_PORT_REDELIVERY', 'TC_FINAL_HIERAGE',
      'TC_FINAL_HIERAGE_VENDOR', 'TC_CVE_MONTH_OFFHIRE', 'TC_CVE_AMOUNT_OFFHIRE', 'TC_BUNKERS_ON_OWNER',
      'TC_OFF_HIRE', 'TXT_ILOHC_TC',
    ];
    assert.deepEqual(tcInColumns.filter((col) => col in fields), []);
  });
});

describe('worksheet trip children (TC-25, TCO-36)', () => {
  const fakeConnection = () => {
    const calls = [];
    return {
      calls,
      async query(sql, params) {
        calls.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
        return [[]];
      },
    };
  };
  const inserts = (calls, table) => calls.filter((c) => c.sql.startsWith(`INSERT INTO ${table} `));

  it('writes revenue off-hire bunkers back as OFF<n> and skips empty off-hire rows', async () => {
    const connection = fakeConnection();
    await replaceTripChildren(connection, 7, {
      offHires: [
        { reason: '', from: '01-01-1970 08:00', to: '01-01-1970 08:00', days: '', hireRate: '30000', amount: '0.00', bunkers: [] },
        { reason: 'ME breakdown', from: '05-09-2026 05:00', to: '06-09-2026 05:00', days: '1.0000', hireRate: '15000', amount: '15000.00',
          bunkers: [{ bunkerId: '29', qty: '10.000', price: '1000.00', amount: '10000.00' }] },
        { reason: 'Bad weather', from: '06-09-2026 09:00', to: '07-09-2026 09:00', days: '1.0000', hireRate: '15000', amount: '15000.00',
          bunkers: [{ bunkerId: '23', qty: '10.000', price: '1000.00', amount: '10000.00' }] },
      ],
      deliveryBunkers: [{ bunkerId: '29', qty: '100', price: '600', amount: '60000', bunkerDate: '' }],
      redeliveryBunkers: [],
    });

    assert.deepEqual(inserts(connection.calls, 'chartering_estimate_tc_slave3').map((c) => c.params[1]), ['ME breakdown', 'Bad weather']);
    const slave5 = inserts(connection.calls, 'chartering_estimate_tc_slave5').map((c) => [c.params[6], c.params[1], c.params[2]]);
    assert.deepEqual(slave5, [['DEL', '29', '60000'], ['OFF0', '29', '10000.00'], ['OFF1', '23', '10000.00']]);
  });

  it('a removed trip (no rows) still clears every slave5 row', async () => {
    const connection = fakeConnection();
    await replaceTripChildren(connection, 7, {});
    assert.ok(connection.calls.some((c) => c.sql === 'DELETE FROM chartering_estimate_tc_slave5 WHERE TC_SLAVE1ID = ?'));
    assert.equal(inserts(connection.calls, 'chartering_estimate_tc_slave5').length, 0);
  });

  it('replaces itinerary legs and expenses for the worksheet trip', async () => {
    const connection = fakeConnection();
    await replaceTripChildren(connection, 9, {
      itinerary: {
        from: { place: 'Antwerp', date: '30-09-2026', notes: 'Discharging here' },
        to: { place: 'Rotterdam', date: '01-10-2026', notes: 'Delivery' },
      },
      itineraryExpenses: [
        {},
        { expenseType: 'Owner', description: 'Port costs', amount: '123.45', notes: 'Worksheet row' },
      ],
    });

    assert.deepEqual(connection.calls.filter(({ sql }) => /slave(?:9|10) WHERE/.test(sql)), [
      { sql: 'DELETE FROM chartering_estimate_tc_slave9 WHERE TC_SLAVE1ID = ?', params: [9] },
      { sql: 'DELETE FROM chartering_estimate_tc_slave10 WHERE TC_SLAVE1ID = ?', params: [9] },
    ]);
    assert.deepEqual(inserts(connection.calls, 'chartering_estimate_tc_slave9').map(({ params }) => params), [
      [9, 'FROM', 'Antwerp', '2026-09-30', 'Discharging here'],
      [9, 'TO', 'Rotterdam', '2026-10-01', 'Delivery'],
    ]);
    assert.deepEqual(inserts(connection.calls, 'chartering_estimate_tc_slave10').map(({ params }) => params), [
      [9, 'Owner', 'Port costs', '123.45', 'Worksheet row'],
    ]);
  });

  it('clears explicitly emptied itinerary data and preserves omitted itinerary data', async () => {
    const itineraryCalls = ({ calls }) => calls.filter(({ sql }) => /chartering_estimate_tc_slave(?:9|10)\b/.test(sql));
    const cleared = fakeConnection();
    await replaceTripChildren(cleared, 9, { itinerary: {}, itineraryExpenses: [] });
    assert.deepEqual(itineraryCalls(cleared).map(({ sql }) => sql), [
      'DELETE FROM chartering_estimate_tc_slave9 WHERE TC_SLAVE1ID = ?',
      'DELETE FROM chartering_estimate_tc_slave10 WHERE TC_SLAVE1ID = ?',
    ]);

    const omitted = fakeConnection();
    await replaceTripChildren(omitted, 9, { hirePeriods: [] });
    assert.deepEqual(itineraryCalls(omitted), []);
  });

  it('replaces only the itinerary part the save sent', async () => {
    const itineraryCalls = ({ calls }) => calls.filter(({ sql }) => /chartering_estimate_tc_slave(?:9|10)\b/.test(sql));
    const expensesOnly = fakeConnection();
    await replaceTripChildren(expensesOnly, 9, { itineraryExpenses: [] });
    assert.deepEqual(itineraryCalls(expensesOnly).map(({ sql }) => sql), [
      'DELETE FROM chartering_estimate_tc_slave10 WHERE TC_SLAVE1ID = ?',
    ]);

    const legsOnly = fakeConnection();
    await replaceTripChildren(legsOnly, 9, { itinerary: { from: { place: 'Antwerp' } } });
    assert.deepEqual(itineraryCalls(legsOnly).map(({ sql }) => sql.split(' (')[0]), [
      'DELETE FROM chartering_estimate_tc_slave9 WHERE TC_SLAVE1ID = ?',
      'INSERT INTO chartering_estimate_tc_slave9',
    ]);
  });

  it('keeps an itinerary expense row that has only Notes', async () => {
    const connection = fakeConnection();
    await replaceTripChildren(connection, 9, {
      itineraryExpenses: [{ expenseType: '', description: '', amount: '', notes: 'Awaiting port invoice' }],
    });
    assert.deepEqual(inserts(connection.calls, 'chartering_estimate_tc_slave10').map(({ params }) => params), [
      [9, null, null, null, 'Awaiting port invoice'],
    ]);
  });

  it('writes the stored Add Period (Extension) rows after the trip rows, with one OFF<n> numbering', async () => {
    const connection = fakeConnection();
    await replaceTripChildren(connection, 7, {
      hirePeriods: [{ delDate: '01-01-2026 00:00', reDelDate: '02-01-2026 00:00', hireRate: '1000', amount: '1000.00' }],
      offHires: [{ reason: '', from: '', to: '', days: '', hireRate: '1000', amount: '0.00', bunkers: [] }],
      tcPeriodExtensions: [{
        terms: { exchangeRate: '2' },
        hirePeriods: [{ delDate: '02-01-2026 00:00', reDelDate: '03-01-2026 00:00', hireRate: '1000', amount: '2000.00' }],
        offHires: [{ reason: 'ext', from: '02-01-2026 06:00', to: '02-01-2026 18:00', days: '0.5000', hireRate: '1000', amount: '1000.00',
          bunkers: [{ bunkerId: '29', qty: '10', price: '10', amount: '100.00' }] }],
      }],
    });
    assert.deepEqual(inserts(connection.calls, 'chartering_estimate_tc_slave8').map((c) => c.params[5]), ['1000.00', '2000.00']);
    assert.deepEqual(inserts(connection.calls, 'chartering_estimate_tc_slave3').map((c) => c.params[1]), ['ext']);
    assert.deepEqual(inserts(connection.calls, 'chartering_estimate_tc_slave5').map((c) => c.params[6]), ['OFF0']);
  });
});

describe('loadTcItinerary', () => {
  it('throws on a failed read instead of returning an empty itinerary that a save would write back', async () => {
    const failing = { query: async () => { throw Object.assign(new Error('Lock wait timeout exceeded'), { code: 'ER_LOCK_WAIT_TIMEOUT' }); } };
    await assert.rejects(() => loadTcItinerary(failing, 9), /Lock wait timeout/);
  });

  it('reads a missing table as empty, as before', async () => {
    const missing = { query: async () => { throw Object.assign(new Error("Table 'zafira.chartering_estimate_tc_slave9' doesn't exist"), { code: 'ER_NO_SUCH_TABLE' }); } };
    assert.deepEqual(await loadTcItinerary(missing, 9), { itinerary: { from: {}, to: {} }, itineraryExpenses: [] });
  });
});

/** Records every statement; answers by the first matching rule, otherwise an empty result. */
function fakeSavePool(rules = []) {
  const log = [];
  const db = {
    log,
    async beginTransaction() { log.push({ sql: 'BEGIN', params: [] }); },
    async commit() { log.push({ sql: 'COMMIT', params: [] }); },
    async rollback() { log.push({ sql: 'ROLLBACK', params: [] }); },
    release() {},
    async getConnection() { return db; },
    async query(sql, params = []) {
      const text = sql.replace(/\s+/g, ' ').trim();
      log.push({ sql: text, params });
      const rule = rules.find(([pattern]) => pattern.test(text));
      return rule ? rule[1](params, text) : [[]];
    },
  };
  return db;
}

/** TC 25002 (COMID 1): the estimate row TCOUTID 1 and the worksheet row TCOUTID 10 for sheet 1. */
const sourceRow = {
  TCOUTID: 1, COMID: 1, SHEET_NO: null, FINAL_STATUS: 1, PERIODID: 0, CHARTERING_PIC: 7, CHARTERING_PIC_1: 75,
  SEL_CHARTERER: 'CH0003', DEL_RANGE_PORT: 'Singapore', RE_DEL_RANGE: 'singapore', TC_PERIOD_EXT_JSON: null,
};
const sheetRow = { ...sourceRow, TCOUTID: 10, SHEET_NO: 1, FINAL_STATUS: 0 };

// Stored trips by TCOUTID: the estimate row 1 has trip 1, the worksheet row 10 has trip 10.
// Internal / management logins the Ops PIC may be; compareRows is how many compare rows the operator update hits.
function savePool({ existing = sheetRow, storedTrips = { 1: [1], 10: [10] }, users = ['75', '83', '126'], compareRows = 1 } = {}) {
  return fakeSavePool([
    [/^SELECT LOGINID FROM login WHERE LOGINID = \?/, (p) => [users.includes(String(p[0])) ? [{ LOGINID: Number(p[0]) }] : []]],
    [/^UPDATE chartering_estimate_tc_compare /, () => [{ affectedRows: compareRows }]],
    [/^SELECT TC_SLAVE1ID FROM chartering_tc_estimate_slave1 WHERE TCOUTID = \? ORDER BY TC_SLAVE1ID ASC FOR UPDATE$/,
      (p) => [(storedTrips[p[0]] || []).map((id) => ({ TC_SLAVE1ID: id }))]],
    [/^SELECT COST_SHEETID, SHEET_NAME FROM cost_sheettc_name_master/, () => [[{ COST_SHEETID: 1, SHEET_NAME: '25002_OPS1' }]]],
    [/^SELECT \* FROM chartering_estimate_tc_master .* AND SHEET_NO = \?/, () => [[existing].filter(Boolean)]],
    [/^SELECT \* FROM chartering_estimate_tc_master WHERE COMID/, () => [[sourceRow]]],
    [/^SELECT TC_SLAVE1ID FROM chartering_tc_estimate_slave1 WHERE TC_SLAVE1ID = \?/, (p) => [[{ TC_SLAVE1ID: p[0] }]]],
    [/^INSERT INTO chartering_estimate_tc_master /, () => [{ insertId: 900 }]],
    [/^INSERT INTO chartering_tc_estimate_slave1 /, () => [{ insertId: 901 }]],
  ]);
}

const saveBody = (header = {}, extra = {}) => ({
  contractType: 'tcout',
  header: { tripTc: '1', period: '', noOfTrip: '1', periodId: '', totalDays: '348.6', totalEarning: '1000.00', ...header },
  trips: [{ slave1Id: '10', randomId: '93761', hirePeriods: [] }],
  ...extra,
});

/** A first save posts the trips of the estimate it clones (TCOUTID 1). */
const asFirstSave = (body) => ({ ...body, trips: [{ ...body.trips[0], slave1Id: '1' }, ...body.trips.slice(1)] });

const statements = (pool, pattern) => pool.log.filter(({ sql }) => pattern.test(sql));
const masterUpdate = (pool) => statements(pool, /^UPDATE chartering_estimate_tc_master SET FINAL_DATETIME = NOW\(\)/)[0];
const allRowsUpdate = (pool) => statements(pool, /^UPDATE chartering_estimate_tc_master SET .* WHERE COMID = \? AND MODULEID = \? AND MCOMPANYID = \?$/);
const slave1Write = (pool) => statements(pool, /^(UPDATE|INSERT INTO) chartering_tc_estimate_slave1 /)[0];
const chartererWrites = (pool) => statements(pool, /^UPDATE chartering_tc_estimate_slave1 SET CHARTERERS_EST = \? WHERE TCOUTID = \?$/);

describe('worksheet header fields (updateTCCostSheetDetails F:25164-25176)', () => {
  const posted = {
    delRangePort: 'Singapore',
    reDelRange: 'Port Kelang',
    charterer: 'CH0004',
    charteringTeam: '8',
    charteringPic1: '76',
    periodId: '3',
  };

  it('validates and maps the posted header; non-management users keep the stored picks', () => {
    assert.deepEqual(worksheetHeaderWrites(posted, { mgmtUser: true }), {
      sheet: { DEL_RANGE_PORT: 'Singapore', RE_DEL_RANGE: 'Port Kelang', SEL_CHARTERER: 'CH0004', CHARTERING_PIC_1: '76' },
      allRows: { PERIODID: '3', CHARTERING_PIC: '8' },
      charterer: 'CH0004',
    });
    assert.deepEqual(worksheetHeaderWrites(posted, { mgmtUser: false }), {
      sheet: { DEL_RANGE_PORT: 'Singapore', RE_DEL_RANGE: 'Port Kelang' },
      allRows: { PERIODID: '3' },
      charterer: undefined,
    });
    assert.deepEqual(worksheetHeaderWrites({}, { mgmtUser: true }), { sheet: {}, allRows: {}, charterer: undefined });
    assert.deepEqual(worksheetHeaderWrites({ delRangePort: '', charteringPic1: '' }, { mgmtUser: true }).sheet,
      { DEL_RANGE_PORT: null, CHARTERING_PIC_1: null });
  });

  it('refuses an over-long range or a non-numeric pick with 400', () => {
    assert.throws(() => worksheetHeaderWrites({ delRangePort: 'x'.repeat(151) }), (e) => e.status === 400 && /at most 150/.test(e.message));
    assert.throws(() => worksheetHeaderWrites({ periodId: 'abc' }), (e) => e.status === 400 && /Period Contract/.test(e.message));
    assert.throws(() => worksheetHeaderWrites({ charteringTeam: '1; DROP' }, { mgmtUser: true }), (e) => e.status === 400);
    assert.throws(() => worksheetHeaderWrites({ charteringPic1: '99999999999' }, { mgmtUser: true }), (e) => e.status === 400);
    assert.throws(() => worksheetHeaderWrites({ reDelRange: { a: 1 } }), (e) => e.status === 400);
  });

  it('existing sheet: writes the sheet row, every TC row and the trip charterer in one transaction', async () => {
    resetTcContractTypeMigrationStateForTests('ready');
    const pool = savePool();
    await dbSaveTcCostSheet(1, 1, saveBody(posted), { mgmtUser: true, pool });

    const master = masterUpdate(pool);
    assert.match(master.sql, /NO_OF_TRIP = \?, FINAL_STATUS = \?, FIXED = 1, TOTAL_DAYS = \?, TOTAL_EARNING = \?, DEL_RANGE_PORT = \?, RE_DEL_RANGE = \?, SEL_CHARTERER = \?, CHARTERING_PIC_1 = \?, UPDATE_ON_DATE = NOW\(\) WHERE TCOUTID = \? AND COMID = \?/);
    assert.deepEqual(master.params.slice(0, 11), ['1', null, '1', 0, '348.6', '1000.00', 'Singapore', 'Port Kelang', 'CH0004', '76', 10]);

    const all = allRowsUpdate(pool);
    assert.equal(all.length, 1);
    assert.equal(all[0].sql, 'UPDATE chartering_estimate_tc_master SET PERIODID = ?, CHARTERING_PIC = ? WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ?');
    assert.deepEqual(all[0].params.slice(0, 3), ['3', '8', 1]);

    const charterer = chartererWrites(pool);
    assert.equal(charterer.length, 1);
    assert.deepEqual(charterer[0].params, ['CH0004', 10]);
    assert.ok(pool.log.indexOf(charterer[0]) > pool.log.indexOf(slave1Write(pool)), 'after the trip writes');

    const order = pool.log.map(({ sql }) => sql);
    assert.equal(order[0], 'BEGIN');
    assert.equal(order.at(-1), 'COMMIT');
    assert.ok(order.indexOf(all[0].sql) > order.indexOf(master.sql));
  });

  it('first save: the cloned sheet row carries the header, then every TC row gets the team and period', async () => {
    resetTcContractTypeMigrationStateForTests('ready');
    const pool = savePool({ existing: null });
    await dbSaveTcCostSheet(1, 4, asFirstSave(saveBody(posted)), { mgmtUser: true, pool });

    const [insert] = statements(pool, /^INSERT INTO chartering_estimate_tc_master /);
    const cols = insert.sql.match(/\(([^)]*)\) VALUES/)[1].split(', ');
    const value = (col) => insert.params[cols.indexOf(col)];
    assert.equal(value('SHEET_NO'), 4);
    assert.equal(value('DEL_RANGE_PORT'), 'Singapore');
    assert.equal(value('RE_DEL_RANGE'), 'Port Kelang');
    assert.equal(value('SEL_CHARTERER'), 'CH0004');
    assert.equal(value('CHARTERING_PIC_1'), '76');
    assert.equal(value('PERIODID'), 0, 'cloned; the all-rows write below sets it');
    assert.ok(!cols.includes('TCOUTID'));

    const all = allRowsUpdate(pool);
    assert.equal(all.length, 1);
    assert.deepEqual(all[0].params.slice(0, 3), ['3', '8', 1]);
    assert.deepEqual(chartererWrites(pool).map(({ params }) => params), [['CH0004', 900]]);
  });

  it('a non-management user keeps the stored Charterers, Chartering Team and PIC 1', async () => {
    resetTcContractTypeMigrationStateForTests('ready');
    const pool = savePool();
    await dbSaveTcCostSheet(1, 1, saveBody(posted), { mgmtUser: false, pool });
    const master = masterUpdate(pool);
    assert.doesNotMatch(master.sql, /SEL_CHARTERER|CHARTERING_PIC/);
    assert.match(master.sql, /DEL_RANGE_PORT = \?, RE_DEL_RANGE = \?/);
    const all = allRowsUpdate(pool);
    assert.equal(all[0].sql, 'UPDATE chartering_estimate_tc_master SET PERIODID = ? WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ?');
    assert.equal(chartererWrites(pool).length, 0);
  });

  it('an older client that posts none of the new keys writes none of them', async () => {
    resetTcContractTypeMigrationStateForTests('ready');
    const pool = savePool();
    const body = saveBody();
    delete body.header.periodId;
    await dbSaveTcCostSheet(1, 1, body, { mgmtUser: true, pool });
    assert.doesNotMatch(masterUpdate(pool).sql, /DEL_RANGE_PORT|RE_DEL_RANGE|SEL_CHARTERER|CHARTERING_PIC|PERIODID/);
    assert.equal(allRowsUpdate(pool).length, 0);
    assert.equal(chartererWrites(pool).length, 0);
  });

  it('a bad header value rolls back before any write', async () => {
    resetTcContractTypeMigrationStateForTests('ready');
    const pool = savePool();
    await assert.rejects(() => dbSaveTcCostSheet(1, 1, saveBody({ periodId: 'x' }), { mgmtUser: true, pool }), (e) => e.status === 400);
    assert.equal(statements(pool, /^(UPDATE|INSERT|DELETE)/).length, 0);
    assert.equal(pool.log.at(-1).sql, 'ROLLBACK');
  });
});

describe('worksheet Save / Submit / Re-Open (Spot worksheet footer)', () => {
  const closedSheet = { ...sheetRow, FINAL_STATUS: 1 };
  const finalStatusParam = (pool) => {
    const master = masterUpdate(pool);
    const sets = master.sql.split(' WHERE ')[0].split(', ');
    // FINAL_DATETIME = NOW() is first and takes no parameter.
    return master.params[sets.slice(1).filter((s) => s.endsWith('?')).findIndex((s) => s.startsWith('FINAL_STATUS'))];
  };

  it('maps the posted status', () => {
    assert.equal(resolveWorksheetStatus(undefined, sheetRow), 0);
    assert.equal(resolveWorksheetStatus('', sheetRow), 0);
    assert.equal(resolveWorksheetStatus(0, sheetRow), 0);
    assert.equal(resolveWorksheetStatus('1', sheetRow), 1);
    assert.equal(resolveWorksheetStatus(0, closedSheet, true), 0);
    assert.equal(resolveWorksheetStatus(1, null), 1);
    assert.equal(resolveWorksheetStatus(0, sheetRow, false), 0);
    for (const bad of [2, -1, 'closed', true, 0.5]) {
      assert.throws(() => resolveWorksheetStatus(bad, sheetRow), (e) => e.status === 400 && /0 \(Save\) or 1 \(Submit\)/.test(e.message), String(bad));
    }
  });

  it('a closed sheet takes only an explicit Re-Open', () => {
    const refuses = (posted, existing, reopen, pattern) => assert.throws(
      () => resolveWorksheetStatus(posted, existing, reopen),
      (e) => e.status === 400 && pattern.test(e.message),
      `${posted}/${existing?.FINAL_STATUS}/${reopen}`,
    );
    const reopenFirst = /^This TC Worksheet sheet is closed\. Re-open it first\.$/;
    refuses(0, closedSheet, undefined, reopenFirst);
    refuses(undefined, closedSheet, undefined, reopenFirst);
    refuses(0, closedSheet, false, reopenFirst);
    refuses(1, closedSheet, undefined, /^This TC Worksheet sheet is already closed\.$/);
    refuses(1, closedSheet, true, /status 0/);
    refuses(0, sheetRow, true, /already open/);
    refuses(0, null, true, /already open/);
    refuses(0, closedSheet, 'yes', /true or false/);
  });

  it('Save writes FINAL_STATUS 0 and Submit writes 1 on an open sheet', async () => {
    resetTcContractTypeMigrationStateForTests('ready');
    const save = savePool();
    await dbSaveTcCostSheet(1, 1, saveBody({}, { finalStatus: 0 }), { pool: save });
    assert.equal(finalStatusParam(save), 0);
    const submit = savePool();
    await dbSaveTcCostSheet(1, 1, saveBody({}, { finalStatus: 1 }), { pool: submit });
    assert.equal(finalStatusParam(submit), 1);
    assert.equal(submit.log.at(-1).sql, 'COMMIT');
  });

  it('Submit on a new sheet clones the row closed', async () => {
    resetTcContractTypeMigrationStateForTests('ready');
    const pool = savePool({ existing: null });
    await dbSaveTcCostSheet(1, 4, asFirstSave(saveBody({}, { finalStatus: 1 })), { pool });
    const [insert] = statements(pool, /^INSERT INTO chartering_estimate_tc_master /);
    const cols = insert.sql.match(/\(([^)]*)\) VALUES/)[1].split(', ');
    assert.equal(insert.params[cols.indexOf('FINAL_STATUS')], 1);
  });

  it('Re-Open (reopen: true, status 0) only reopens a closed sheet, deciding on a locked read', async () => {
    resetTcContractTypeMigrationStateForTests('ready');
    const loadedPayload = {
      ...saveBody({ charterer: 'CH0004', periodId: '3', delRangePort: 'Changed', totalDays: '999' }, { finalStatus: 0, reopen: true }),
    };
    loadedPayload.trips[0].tcPeriodExtensions = [{ hirePeriods: [{ delDate: '01-01-2027', hireRate: '1' }] }];
    for (const body of [{ finalStatus: 0, reopen: true }, loadedPayload]) {
      const pool = savePool({ existing: closedSheet });
      await dbSaveTcCostSheet(1, 1, body, { mgmtUser: true, pool });
      const writes = statements(pool, /^(UPDATE|INSERT|DELETE)/);
      assert.deepEqual(writes.map(({ sql, params }) => [sql, params.slice(0, 2)]), [[
        'UPDATE chartering_estimate_tc_master SET FINAL_STATUS = 0, FINAL_DATETIME = NOW(), UPDATE_ON_DATE = NOW() WHERE TCOUTID = ? AND COMID = ? AND MODULEID = ? AND MCOMPANYID = ?',
        [10, 1],
      ]], JSON.stringify(Object.keys(body)));
      assert.equal(pool.log.at(-1).sql, 'COMMIT');
      const [read] = statements(pool, /^SELECT \* FROM chartering_estimate_tc_master .* AND SHEET_NO = \?/);
      assert.match(read.sql, /LIMIT 1 FOR UPDATE$/);
      assert.ok(pool.log.indexOf(read) < pool.log.indexOf(writes[0]));
    }
  });

  it('refuses a stale Save or Submit on a closed sheet and a bad status, before any write', async () => {
    resetTcContractTypeMigrationStateForTests('ready');
    for (const [existing, extra, pattern] of [
      [closedSheet, { finalStatus: 1 }, /^This TC Worksheet sheet is already closed\.$/],
      [closedSheet, { finalStatus: 0 }, /^This TC Worksheet sheet is closed\. Re-open it first\.$/],
      [closedSheet, {}, /Re-open it first/],
      [sheetRow, { finalStatus: 0, reopen: true }, /already open/],
      [sheetRow, { finalStatus: 'x' }, /0 \(Save\) or 1 \(Submit\)/],
    ]) {
      const pool = savePool({ existing });
      await assert.rejects(() => dbSaveTcCostSheet(1, 1, saveBody({}, extra), { pool }), (e) => e.status === 400 && pattern.test(e.message));
      assert.equal(statements(pool, /^(UPDATE|INSERT|DELETE)/).length, 0);
      assert.equal(pool.log.at(-1).sql, 'ROLLBACK');
    }
  });
});

describe('worksheet Add Period (Extension) save', () => {
  const storedJson = JSON.stringify({ version: 1, periods: [{
    terms: { exchangeRate: '1' },
    hirePeriods: [{ delDate: '01-01-2026 00:00', reDelDate: '02-01-2026 00:00', hireRate: '900', amount: '900.00' }],
    offHires: [],
  }] });
  const posted = [{
    terms: { exchangeRate: '2', addComm: '3.75', delRangePort: 'Singapore' },
    hirePeriods: [
      { delDate: '22-10-2026 00:01', reDelDate: '21-11-2026 00:01', days: '30', hireRate: '15000', amount: '900000.00', randomId: '' },
      { delDate: '', reDelDate: '', days: '', hireRate: '', amount: '' },
    ],
    offHires: [{ reason: 'ext', from: '01-11-2026 06:00', to: '01-11-2026 18:00', days: '0.5', hireRate: '15000', amount: '15000.00',
      bunkers: [{ bunkerId: '29', qty: '10', price: '600', amount: '6000.00' }] }],
  }];
  const extPool = (existing) => {
    const pool = savePool({ existing: { ...existing, TC_PERIOD_EXT_JSON: storedJson } });
    return pool;
  };
  const bodyWith = (tcPeriodExtensions) => {
    const body = saveBody();
    body.trips[0] = { ...body.trips[0], hirePeriods: [{ delDate: '07-11-2025 09:00', reDelDate: '22-10-2026 00:01', hireRate: '15000' }] };
    if (tcPeriodExtensions !== undefined) body.trips[0].tcPeriodExtensions = tcPeriodExtensions;
    return body;
  };
  const slave8Amounts = (pool) => statements(pool, /^INSERT INTO chartering_estimate_tc_slave8 /).map(({ params }) => params[5]);

  it('validates the TC Recap shape', () => {
    assert.equal(postedTcPeriodExtensions({}), undefined);
    assert.deepEqual(postedTcPeriodExtensions({ tcPeriodExtensions: [] }), []);
    const saved = postedTcPeriodExtensions({ tcPeriodExtensions: posted });
    assert.equal(saved[0].hirePeriods.length, 1, 'the blank hire row is dropped');
    assert.deepEqual(saved[0].terms, posted[0].terms);
    for (const bad of [
      null,
      {},
      'x',
      [null],
      [{ terms: 'x' }],
      [{ terms: { exchangeRate: { a: 1 } } }],
      [{ hirePeriods: {} }],
      [{ hirePeriods: ['x'] }],
      [{ hirePeriods: [{ hireRate: '15,000' }] }],
      [{ hirePeriods: [{ delDate: ['x'] }] }],
      [{ offHires: [{ days: 'abc' }] }],
      [{ offHires: [{ reason: 'x', bunkers: 'x' }] }],
      [{ offHires: [{ reason: 'x', bunkers: [{ qty: 'ten' }] }] }],
    ]) {
      assert.throws(() => postedTcPeriodExtensions({ tcPeriodExtensions: bad }), (e) => e.status === 400 && /Add Period \(Extension\)/.test(e.message), JSON.stringify(bad));
    }
  });

  it('posted extensions: rows follow the trip rows and the JSON goes on the sheet row (update)', async () => {
    resetTcContractTypeMigrationStateForTests('ready');
    const pool = extPool(sheetRow);
    await dbSaveTcCostSheet(1, 1, bodyWith(posted), { pool });
    const master = masterUpdate(pool);
    assert.match(master.sql, /TC_PERIOD_EXT_JSON = \?, UPDATE_ON_DATE = NOW\(\)/);
    const json = JSON.parse(master.params.find((p) => typeof p === 'string' && p.startsWith('{"version"')));
    assert.equal(json.version, 1);
    assert.deepEqual(json.periods[0].terms, posted[0].terms);
    assert.equal(json.periods[0].hirePeriods.length, 1);
    assert.equal(slave8Amounts(pool).length, 2);
    assert.equal(slave8Amounts(pool)[1], '900000.00');
    assert.deepEqual(statements(pool, /^INSERT INTO chartering_estimate_tc_slave3 /).map(({ params }) => params[1]), ['ext']);
    assert.deepEqual(statements(pool, /^INSERT INTO chartering_estimate_tc_slave5 /).map(({ params }) => params[6]), ['OFF0']);
  });

  it('posted extensions on a first save override the cloned JSON', async () => {
    resetTcContractTypeMigrationStateForTests('ready');
    const pool = savePool({ existing: null });
    await dbSaveTcCostSheet(1, 4, asFirstSave(bodyWith(posted)), { pool });
    const [insert] = statements(pool, /^INSERT INTO chartering_estimate_tc_master /);
    const cols = insert.sql.match(/\(([^)]*)\) VALUES/)[1].split(', ');
    assert.equal(cols.filter((c) => c === 'TC_PERIOD_EXT_JSON').length, 1);
    assert.equal(JSON.parse(insert.params[cols.indexOf('TC_PERIOD_EXT_JSON')]).periods[0].terms.exchangeRate, '2');
    assert.equal(slave8Amounts(pool)[1], '900000.00');
  });

  it('an empty list removes the extensions', async () => {
    resetTcContractTypeMigrationStateForTests('ready');
    const pool = extPool(sheetRow);
    await dbSaveTcCostSheet(1, 1, bodyWith([]), { pool });
    const master = masterUpdate(pool);
    const sets = master.sql.split(' WHERE ')[0].split(', ').slice(1).filter((s) => s.endsWith('?'));
    assert.equal(master.params[sets.indexOf('TC_PERIOD_EXT_JSON = ?')], null);
    assert.equal(slave8Amounts(pool).length, 1);
  });

  it('absent key keeps the stored extensions and writes their rows back', async () => {
    resetTcContractTypeMigrationStateForTests('ready');
    const pool = extPool(sheetRow);
    await dbSaveTcCostSheet(1, 1, bodyWith(undefined), { pool });
    assert.doesNotMatch(masterUpdate(pool).sql, /TC_PERIOD_EXT_JSON/);
    assert.deepEqual(slave8Amounts(pool), [null, '900.00']);
  });

  it('malformed extensions are refused before any write', async () => {
    resetTcContractTypeMigrationStateForTests('ready');
    const pool = extPool(sheetRow);
    await assert.rejects(() => dbSaveTcCostSheet(1, 1, bodyWith({ periods: [] }), { pool }), (e) => e.status === 400);
    assert.equal(statements(pool, /^(UPDATE|INSERT|DELETE)/).length, 0);
    assert.equal(pool.log.at(-1).sql, 'ROLLBACK');
  });
});

describe('worksheet Add Period (Extension) save -> reload dates', () => {
  // mysql2 hands DATETIME columns back as Date objects; loadTripExtras formats them with formatDateTimeDMY.
  const reloadRow = (params) => ({
    delDate: formatDateTimeDMY(new Date(params[1])),
    reDelDate: formatDateTimeDMY(new Date(params[2])),
    hireRate: params[4],
  });

  for (const [label, delDate, reDelDate] of [
    ['ISO', '2026-10-22', '2026-11-21'],
    ['dd-mm-yyyy', '22-10-2026', '21-11-2026'],
    ['dd-mm-yyyy hh:mm', '22-10-2026 00:01', '21-11-2026 00:01'],
    ['empty dates', '', ''],
  ]) {
    it(`an extension posted with ${label} dates reloads in its own block`, async () => {
      resetTcContractTypeMigrationStateForTests('ready');
      const pool = savePool();
      const body = saveBody();
      body.trips[0] = {
        ...body.trips[0],
        hirePeriods: [{ delDate: '07-11-2025 09:00', reDelDate: '22-10-2026 00:01', hireRate: '15000' }],
        tcPeriodExtensions: [{ terms: { exchangeRate: '1' }, hirePeriods: [{ delDate, reDelDate, hireRate: '16000' }], offHires: [] }],
      };
      await dbSaveTcCostSheet(1, 1, body, { pool });

      const master = masterUpdate(pool);
      const json = master.params.find((p) => typeof p === 'string' && p.startsWith('{"version"'));
      const rows = statements(pool, /^INSERT INTO chartering_estimate_tc_slave8 /).map(({ params }) => reloadRow(params));
      const split = splitTcPeriodExtensions({ hirePeriods: rows, offHires: [] }, json);
      assert.equal(split.hirePeriods.length, 1, 'Period 1 keeps only its own row');
      assert.equal(split.tcPeriodExtensions.length, 1);
      assert.deepEqual(split.tcPeriodExtensions[0].hirePeriods.map((r) => r.hireRate), ['16000.00']);
      if (delDate) assert.equal(JSON.parse(json).periods[0].hirePeriods[0].delDate.slice(0, 10), '22-10-2026');
    });
  }

  it('refuses an extension date it cannot read, or a date that does not exist', () => {
    for (const bad of ['31/31/2026', '31-02-2026', '29-02-2026 10:00', '2026-02-30', '01-01-2026 24:00']) {
      assert.throws(
        () => postedTcPeriodExtensions({ tcPeriodExtensions: [{ hirePeriods: [{ delDate: bad, hireRate: '1' }] }] }),
        (e) => e.status === 400 && e.message.includes(`"${bad}" is not a valid date`),
        bad,
      );
    }
  });

  it('stores the off-hire reason trimmed and figures at column scale, and reloads them in the extension', async () => {
    resetTcContractTypeMigrationStateForTests('ready');
    const pool = savePool();
    const body = saveBody();
    body.trips[0] = {
      ...body.trips[0],
      hirePeriods: [{ delDate: '07-11-2025 09:00', reDelDate: '22-10-2026 00:01', hireRate: '15000' }],
      tcPeriodExtensions: [{
        terms: { exchangeRate: '1' },
        hirePeriods: [{ delDate: '22-10-2026 00:01', reDelDate: '21-11-2026 00:01', days: '30.000005', hireRate: '1.005', amount: '30.155' }],
        offHires: [{ reason: '  Engine failure  ', from: '01-11-2026 06:00', to: '01-11-2026 18:00', days: '0.50005', hireRate: '1.005', amount: '0.505',
          bunkers: [{ bunkerId: '29', qty: '10.0005', price: '600.005', amount: '6000.055' }] }],
      }],
    };
    await dbSaveTcCostSheet(1, 1, body, { pool });

    const json = JSON.parse(masterUpdate(pool).params.find((p) => typeof p === 'string' && p.startsWith('{"version"')));
    assert.deepEqual(json.periods[0].hirePeriods[0], {
      delDate: '22-10-2026 00:01', reDelDate: '21-11-2026 00:01', days: '30.00001', hireRate: '1.01', amount: '30.16',
    });
    const off = json.periods[0].offHires[0];
    assert.equal(off.reason, 'Engine failure');
    assert.deepEqual([off.days, off.hireRate, off.amount], ['0.5001', '1.01', '0.51']);
    assert.deepEqual(off.bunkers[0], { bunkerId: '29', qty: '10.001', price: '600.01', amount: '6000.06' });

    // Rows carry the same values the JSON does.
    const [s8] = statements(pool, /^INSERT INTO chartering_estimate_tc_slave8 /).slice(1);
    assert.deepEqual(s8.params.slice(3, 6), ['30.00001', '1.01', '30.16']);
    const [s3] = statements(pool, /^INSERT INTO chartering_estimate_tc_slave3 /);
    assert.deepEqual([s3.params[1], s3.params[4], s3.params[5], s3.params[6]], ['Engine failure', '0.5001', '1.01', '0.51']);

    // Reload: rows as the DB returns them, split against the stored JSON.
    const split = splitTcPeriodExtensions({
      hirePeriods: [
        { delDate: '07-11-2025 09:00', reDelDate: '22-10-2026 00:01', hireRate: '15000.00' },
        { delDate: '22-10-2026 00:01', reDelDate: '21-11-2026 00:01', hireRate: '1.01' },
      ],
      offHires: [{ reason: 'Engine failure', from: '01-11-2026 06:00', to: '01-11-2026 18:00', days: '0.5001', hireRate: '1.01' }],
    }, JSON.stringify(json));
    assert.equal(split.tcPeriodExtensions.length, 1);
    assert.equal(split.hirePeriods.length, 1);
    assert.equal(split.offHires.length, 0);
  });
});

describe('worksheet trips belong to the sheet', () => {
  const body = (...ids) => ({ ...saveBody(), trips: ids.map((slave1Id) => ({ slave1Id, hirePeriods: [] })) });

  it('a charterer change reaches every stored trip of the sheet, posted or not', async () => {
    resetTcContractTypeMigrationStateForTests('ready');
    const pool = savePool({ storedTrips: { 10: [10, 11] } });
    await dbSaveTcCostSheet(1, 1, { ...body('10'), header: { ...saveBody().header, charterer: 'CH0004' } }, { mgmtUser: true, pool });
    assert.deepEqual(chartererWrites(pool).map(({ params }) => params), [['CH0004', 10]]);
    assert.equal(pool.log.at(-1).sql, 'COMMIT');
  });

  it('accepts the stored trips in order, and new trips without an id', async () => {
    resetTcContractTypeMigrationStateForTests('ready');
    for (const [stored, ids] of [[[10, 11], ['10', '11']], [[10, 11], ['10', '']], [[], ['']]]) {
      const pool = savePool({ storedTrips: { 10: stored } });
      await dbSaveTcCostSheet(1, 1, body(...ids), { pool });
      assert.equal(pool.log.at(-1).sql, 'COMMIT', JSON.stringify(ids));
    }
  });

  it('refuses a first trip that is not the lowest stored trip, an unknown or a repeated trip, before any write', async () => {
    resetTcContractTypeMigrationStateForTests('ready');
    for (const [stored, ids, pattern] of [
      [[10, 11], ['11', '10'], /first trip is not this sheet's first trip/],
      [[10, 11], ['', '10'], /first trip is not this sheet's first trip/],
      [[10], ['99'], /first trip/],
      [[], ['10'], /first trip/],
      [[10, 11], ['10', '99'], /Trip 99 is not a trip of this sheet/],
      [[10, 11], ['10', '10'], /Trip 10 is repeated/],
    ]) {
      const pool = savePool({ storedTrips: { 10: stored } });
      await assert.rejects(() => dbSaveTcCostSheet(1, 1, body(...ids), { pool }), (e) => e.status === 400 && pattern.test(e.message), JSON.stringify(ids));
      assert.equal(statements(pool, /^(UPDATE|INSERT|DELETE)/).length, 0);
      assert.equal(pool.log.at(-1).sql, 'ROLLBACK');
    }
  });

  it('on a first save the posted trips are checked against the estimate it clones', async () => {
    resetTcContractTypeMigrationStateForTests('ready');
    const pool = savePool({ existing: null });
    await assert.rejects(() => dbSaveTcCostSheet(1, 4, body('10'), { pool }), (e) => e.status === 400);
    const ok = savePool({ existing: null });
    await dbSaveTcCostSheet(1, 4, body('1'), { pool: ok });
    assert.equal(ok.log.at(-1).sql, 'COMMIT');
  });
});

describe('new trip rows start with the sheet charterer', () => {
  const insertedCharterers = (pool) => statements(pool, /^INSERT INTO chartering_tc_estimate_slave1 /).map(({ sql, params }) => {
    const cols = sql.match(/\(TCOUTID, UPDATE_ON_DATE, ([^)]*)\)/)[1].split(', ');
    return params[1 + cols.indexOf('CHARTERERS_EST')];
  });

  it('a first save seeds the inherited master charterer, or the one it writes', async () => {
    resetTcContractTypeMigrationStateForTests('ready');
    const inherited = savePool({ existing: null });
    await dbSaveTcCostSheet(1, 4, asFirstSave(saveBody()), { mgmtUser: true, pool: inherited });
    assert.deepEqual(insertedCharterers(inherited), ['CH0003']);
    const changed = savePool({ existing: null });
    await dbSaveTcCostSheet(1, 4, asFirstSave(saveBody({ charterer: 'CH0004' })), { mgmtUser: true, pool: changed });
    assert.deepEqual(insertedCharterers(changed), ['CH0004']);
  });

  it('a trip added to a stored sheet gets the stored charterer; stored trips keep theirs', async () => {
    resetTcContractTypeMigrationStateForTests('ready');
    const pool = savePool({ existing: { ...sheetRow, SEL_CHARTERER: 'CH0007' } });
    const body = saveBody();
    body.trips = [{ slave1Id: '10', hirePeriods: [] }, { slave1Id: '', hirePeriods: [] }];
    await dbSaveTcCostSheet(1, 1, body, { pool });
    assert.deepEqual(insertedCharterers(pool), ['CH0007']);
    const [update] = statements(pool, /^UPDATE chartering_tc_estimate_slave1 SET .* WHERE TC_SLAVE1ID = \? AND TCOUTID = \?$/);
    assert.doesNotMatch(update.sql, /CHARTERERS_EST/);
    assert.equal(chartererWrites(pool).length, 0);
  });
});

describe('worksheet CP Date, Laycan, voyage terms and Ops PIC (Spot flow, owner rule)', () => {
  const terms = {
    speedLaden: '12.5', speedBallast: '13', foConsLaden: '28.005', doConsLaden: '0.1', foConsBallast: '25', doConsBallast: '0.1',
    foConsLdg: '5', doConsLdg: '0.2', foConsDisch: '6', doConsDisch: '0.2', foConsIdle: '3', doConsIdle: '0.1',
    loadRate: '5000', dischRate: '4500',
  };
  const columns = {
    speedLaden: 'SPD_LADEN_TCCP', speedBallast: 'SPD_BLST_TCCP', foConsLaden: 'FO_CONS_LDN_TCCP', doConsLaden: 'DO_CONS_LDN_TCCP',
    foConsBallast: 'FO_CONS_BLST_TCCP', doConsBallast: 'DO_CONS_BLST_TCCP', foConsLdg: 'FO_CONS_LDN2_TCCP', doConsLdg: 'DO_CONS_LDN2_TCCP',
    foConsDisch: 'FO_CONS_DISH_TCCP', doConsDisch: 'DO_CONS_DISH_TCCP', foConsIdle: 'FO_CONS_IDLE_TCCP', doConsIdle: 'DO_CONS_IDLE_TCCP',
    loadRate: 'LODE_RATE_TCCP', dischRate: 'DISH_RATE_TCCP',
  };

  it('maps CP Date, Laycan and the 14 voyage terms to the sheet row for any user', () => {
    const { sheet, allRows } = worksheetHeaderWrites({ cpDate: '06-01-2026', laycanFrom: '01-02-2026 08:00', laycanTo: '2026-02-05', ...terms }, { mgmtUser: false });
    assert.equal(sheet.CP_DATE1, '2026-01-06');
    assert.equal(sheet.LAYCAN_FROM, '2026-02-01 08:00:00');
    assert.equal(sheet.LAYCAN_TO, '2026-02-05 00:00:00');
    for (const [key, column] of Object.entries(columns)) {
      assert.equal(sheet[column], key === 'foConsLaden' ? '28.01' : Number(terms[key]).toFixed(2), key);
    }
    assert.deepEqual(allRows, {});
  });

  it('clears a date to the placeholder and a term to NULL, as the TC Recap save does', () => {
    const { sheet } = worksheetHeaderWrites({ cpDate: '', laycanFrom: '', speedLaden: '' });
    assert.deepEqual(sheet, { CP_DATE1: '1970-01-01', LAYCAN_FROM: '1970-01-01 08:00:00', SPD_LADEN_TCCP: null });
  });

  it('refuses an impossible date, a non-number and an out-of-range figure with 400', () => {
    for (const [header, pattern] of [
      [{ cpDate: '31-02-2026' }, /CP Date: "31-02-2026" is not a valid date/],
      [{ laycanTo: '29-02-2026 10:00' }, /Laycan To: "29-02-2026 10:00" is not a valid date/],
      [{ laycanFrom: 'soon' }, /Laycan From: "soon" is not a valid date/],
      [{ loadRate: '5,000' }, /Load Rate must be a number/],
      [{ speedLaden: '1'.repeat(17) }, /Speed Laden is too large/],
      [{ doConsIdle: { a: 1 } }, /DO Cons Idle is not valid/],
    ]) {
      assert.throws(() => worksheetHeaderWrites(header), (e) => e.status === 400 && pattern.test(e.message), JSON.stringify(header));
    }
  });

  it('existing sheet: writes the new columns on this sheet row only, in the save transaction', async () => {
    resetTcContractTypeMigrationStateForTests('ready');
    const pool = savePool();
    await dbSaveTcCostSheet(1, 1, saveBody({ cpDate: '06-01-2026', laycanFrom: '01-02-2026 08:00', laycanTo: '05-02-2026', ...terms }), { pool });
    const master = masterUpdate(pool);
    const sets = master.sql.split(' WHERE ')[0].split(', ').slice(1).filter((s) => s.endsWith('?')).map((s) => s.replace(/ = \?$/, ''));
    const value = (column) => master.params[sets.indexOf(column)];
    assert.equal(value('CP_DATE1'), '2026-01-06');
    assert.equal(value('LAYCAN_FROM'), '2026-02-01 08:00:00');
    assert.equal(value('LAYCAN_TO'), '2026-02-05 00:00:00');
    assert.equal(value('FO_CONS_LDN_TCCP'), '28.01');
    assert.equal(value('DISH_RATE_TCCP'), '4500.00');
    assert.match(master.sql, /WHERE TCOUTID = \? AND COMID = \? AND MODULEID = \? AND MCOMPANYID = \?$/);
    assert.equal(allRowsUpdate(pool).length, 1, 'only the existing PERIODID all-rows write');
    assert.doesNotMatch(allRowsUpdate(pool)[0].sql, /CP_DATE1|LAYCAN|_TCCP/);
    assert.equal(pool.log.at(-1).sql, 'COMMIT');
  });

  it('first save: the cloned sheet row carries the new values', async () => {
    resetTcContractTypeMigrationStateForTests('ready');
    const pool = savePool({ existing: null });
    await dbSaveTcCostSheet(1, 4, asFirstSave(saveBody({ cpDate: '06-01-2026', speedLaden: '12.5' })), { pool });
    const [insert] = statements(pool, /^INSERT INTO chartering_estimate_tc_master /);
    const cols = insert.sql.match(/\(([^)]*)\) VALUES/)[1].split(', ');
    assert.equal(insert.params[cols.indexOf('CP_DATE1')], '2026-01-06');
    assert.equal(insert.params[cols.indexOf('SPD_LADEN_TCCP')], '12.50');
  });

  it('Ops PIC: any user sets the Operator on the nomination compare row(s), after a login check', async () => {
    resetTcContractTypeMigrationStateForTests('ready');
    for (const [existing, sheetId, wrap] of [[sheetRow, 1, (b) => b], [null, 4, asFirstSave]]) {
      const pool = savePool({ existing });
      await dbSaveTcCostSheet(1, sheetId, wrap(saveBody({ operatorId: '83' })), { mgmtUser: false, pool });
      const [update] = statements(pool, /^UPDATE chartering_estimate_tc_compare /);
      assert.equal(update.sql, 'UPDATE chartering_estimate_tc_compare SET OPERATOR = ? WHERE COMID = ? AND MODULEID = ? AND MCOMPANYID = ?');
      assert.deepEqual(update.params.slice(0, 2), ['83', 1]);
      assert.equal(pool.log.at(-1).sql, 'COMMIT');
    }
  });

  it('Ops PIC is required, must be an internal or management user, and needs a compare row', async () => {
    resetTcContractTypeMigrationStateForTests('ready');
    for (const [operatorId, options, status, pattern] of [
      ['', {}, 400, /Select the Operator/],
      ['0', {}, 400, /Select the Operator/],
      ['999', {}, 400, /not an internal or management user/],
      ['83', { compareRows: 0 }, 404, /Ops TC entry not found/],
    ]) {
      const pool = savePool(options);
      await assert.rejects(() => dbSaveTcCostSheet(1, 1, saveBody({ operatorId }), { pool }), (e) => e.status === status && pattern.test(e.message), operatorId);
      assert.equal(pool.log.at(-1).sql, 'ROLLBACK');
    }
  });

  it('a save without the new keys writes none of them', async () => {
    resetTcContractTypeMigrationStateForTests('ready');
    const pool = savePool();
    await dbSaveTcCostSheet(1, 1, saveBody(), { pool });
    assert.doesNotMatch(masterUpdate(pool).sql, /CP_DATE1|LAYCAN|_TCCP/);
    assert.equal(statements(pool, /^UPDATE chartering_estimate_tc_compare /).length, 0);
  });
});

describe('worksheet sheet Date', () => {
  const datePool = (originalDate) => {
    const calls = [];
    return {
      calls,
      async query(sql, params) {
        calls.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
        return [[{ TC_DATE: originalDate }]];
      },
    };
  };

  it('shows the original TC row Date when the sheet row has the 1970 placeholder', async () => {
    const pool = datePool('2026-11-20');
    assert.equal(await loadSheetTcDate(pool, { TC_DATE: '1970-01-01', SHEET_NO: 6 }, 5), '20-11-2026');
    assert.equal(pool.calls.length, 1);
    assert.match(pool.calls[0].sql, /JOIN chartering_estimate_tc_master m ON m\.TCOUTID = c\.TCOUTID WHERE c\.COMID = \?/);
    assert.equal(pool.calls[0].params[0], 5);
  });

  it('keeps the sheet own Date and does not look up the original', async () => {
    const pool = datePool('2026-11-20');
    assert.equal(await loadSheetTcDate(pool, { TC_DATE: '2026-12-01', SHEET_NO: 6 }, 5), '01-12-2026');
    assert.equal(pool.calls.length, 0);
  });

  it('stays blank on the original row and when the original Date is the placeholder too', async () => {
    assert.equal(await loadSheetTcDate(datePool('2026-11-20'), { TC_DATE: '1970-01-01', SHEET_NO: null }, 5), '');
    assert.equal(await loadSheetTcDate(datePool('1970-01-01'), { TC_DATE: null, SHEET_NO: 6 }, 5), '');
  });
});

describe('worksheetHeaderWrites: fields the TC Recap lets the user edit', () => {
  it('writes Date, CP Type, Law, Brokerage Paid By, Masters Name, Wind Force, CP Speed and More Info on the sheet row for any user', () => {
    const { sheet, allRows } = worksheetHeaderWrites({
      tcDate: '05-12-2026', cpType: '2', lawArbit: '1', broCommPayable: 'Owner', mastersName: 'A. Master',
      windForce: '4', cpSpeed: '12.345', additInform: 'More info',
    }, { mgmtUser: false });
    assert.deepEqual(sheet, {
      TC_DATE: '2026-12-05', SEL_CP_TYPE: '2', LAW_ARBITRA: '1', BRO_COMM_PAYABLE: 'Owner', MASTERS_NAME: 'A. Master',
      WIND_FORCE_TCCP: '4.00', CP_SPD_TCCP: '12.35', ADDIT_INFORM: 'More info',
    });
    assert.deepEqual(allRows, {});
  });

  it('refuses an impossible Date and a non-numeric CP Speed', () => {
    assert.throws(() => worksheetHeaderWrites({ tcDate: '31-02-2026' }), (e) => e.status === 400);
    assert.throws(() => worksheetHeaderWrites({ cpSpeed: 'fast' }), (e) => e.status === 400);
  });

  it('a changed Vessel writes its id, business type and the particulars its pick refilled; empty is refused', () => {
    const { sheet } = worksheetHeaderWrites({
      vesselImoId: '57',
      vessel: { businessTypeId: '2', vesselType: 'SMALL TANKER', flag: 'MT', loa1: '183', lastDd: '01-06-2025', bFullSpeedCp: '13.5' },
    });
    assert.equal(sheet.VESSEL_IMO_ID, '57');
    assert.equal(sheet.ESTIMATE_TYPE, '2');
    assert.equal(sheet.VESSEL_TYPE, 'SMALL TANKER');
    assert.equal(sheet.LOA1, '183');
    assert.equal(sheet.LAST_DD, '2025-06-01');
    assert.equal(sheet.B_FULL_SPEED_CP, '13.50');
    assert.throws(() => worksheetHeaderWrites({ vesselImoId: '' }), (e) => e.status === 400 && /Vessel/.test(e.message));
  });
});
