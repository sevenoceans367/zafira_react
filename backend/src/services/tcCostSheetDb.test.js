import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { replaceTripChildren, tripSlave1Fields } from './tcCostSheetDb.js';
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
