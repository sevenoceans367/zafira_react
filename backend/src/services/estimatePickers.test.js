import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { isDbConfigured } from '../config.js';
import { dbSearchVessels, listEstimateVesselsOn } from './estimateDetailDb.js';
import { listPortsPageOn, PORT_FIRST_PAGE_SIZE, searchEstimatePorts } from './portDistanceService.js';

/** Records every statement and answers with the given rows. */
function fakeDb(rows = []) {
  const log = [];
  return {
    log,
    async query(sql, params = []) {
      log.push({ sql, params });
      return [rows];
    },
  };
}

const VESSEL_ROW = {
  VESSEL_IMO_ID: 41,
  VESSEL_NAME: 'ALPINE MAYA',
  IMO_NO: '9123456',
  DWT: 49999,
  VESSEL_TYPE: 5,
  VESSEL_TYPE_API: 'Oil Tanker',
  COUNTRY_CODE: 'SG',
  FLAG: 12,
  LOA: '183',
  GRT_NRT: '29000',
};

let fetchCalls;
let realFetch;
beforeEach(() => {
  fetchCalls = 0;
  realFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    fetchCalls += 1;
    throw new Error('external API must not be called');
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe('estimate Vessel picker list (Legacy getVesselTypeListMemberWise)', () => {
  it('lists the business type vessels by name, unpaged', async () => {
    const db = fakeDb([VESSEL_ROW]);
    const rows = await listEstimateVesselsOn(db, 2);
    assert.equal(db.log.length, 1);
    assert.match(db.log[0].sql, /FROM vessel_imo_master\s+WHERE BUSINESSTYPEID = \?\s+ORDER BY VESSEL_NAME$/);
    assert.doesNotMatch(db.log[0].sql, /LIMIT/);
    assert.deepEqual(db.log[0].params, ['2']);
    assert.equal(rows[0].id, '41');
    assert.equal(rows[0].vesselName, 'ALPINE MAYA');
    assert.equal(rows[0].name, 'ALPINE MAYA(SG-Oil Tanker-9123456)');
  });

  it('lists every vessel when no valid business type is given', async () => {
    for (const type of [undefined, '', "2' OR '1'='1"]) {
      const db = fakeDb([]);
      await listEstimateVesselsOn(db, type);
      assert.doesNotMatch(db.log[0].sql, /WHERE/);
      assert.deepEqual(db.log[0].params, []);
    }
  });

  it('empty query returns the list and never calls NavAPI', async () => {
    for (const query of ['', '   ', undefined]) {
      const db = fakeDb([VESSEL_ROW]);
      const result = await dbSearchVessels(query, { businessType: '2' }, db);
      assert.equal(result.rows.length, 1);
      assert.equal(result.source, 'db');
      assert.deepEqual(db.log[0].params, ['2']);
    }
    assert.equal(fetchCalls, 0);
  });

  it('a one-character query still returns nothing and runs no SQL', async () => {
    const db = fakeDb([VESSEL_ROW]);
    const result = await dbSearchVessels('a', { businessType: '2' }, db);
    assert.deepEqual(result.rows, []);
    assert.equal(db.log.length, 0);
    assert.equal(fetchCalls, 0);
  });
});

describe('estimate port picker first page (Legacy options.php?id=84)', () => {
  it('reads the first page of port_master in PortId order', async () => {
    const db = fakeDb([
      { PortId: 2, PortName: 'Aabenraa', PortCode: 'DK01', COUNTRY_KEY: 'DK' },
      { PortId: 3, PortName: 'Aaheim', PortCode: 'NO01', COUNTRY_KEY: null },
    ]);
    const rows = await listPortsPageOn(db);
    assert.match(db.log[0].sql, /FROM port_master\s+ORDER BY PortId\s+LIMIT \?$/);
    assert.deepEqual(db.log[0].params, [PORT_FIRST_PAGE_SIZE]);
    assert.equal(PORT_FIRST_PAGE_SIZE, 50);
    assert.deepEqual(rows, [
      { id: '2', name: 'Aabenraa (DK)', portCode: 'DK01' },
      { id: '3', name: 'Aaheim (NO01)', portCode: 'NO01' },
    ]);
  });

  it('empty query never calls Seametrix', { skip: isDbConfigured() && 'DB env is set; run with DB_* unset' }, async () => {
    assert.deepEqual(await searchEstimatePorts(''), []);
    assert.deepEqual(await searchEstimatePorts('  '), []);
    assert.equal(fetchCalls, 0);
  });
});
