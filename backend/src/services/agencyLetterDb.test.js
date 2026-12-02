import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildLetterPort,
  deleteAgencyLetterOn,
  saveAgencyLetterOn,
  tcPdfVoyage,
} from './agencyLetterDb.js';
import { getLetterStore } from './agencyLetterStores.js';

/** Records every statement; answers by the first matching rule, otherwise an empty result. */
function fakeDb(rules = []) {
  const log = [];
  return {
    log,
    sql: () => log.map((entry) => entry.sql).join('\n'),
    async beginTransaction() { log.push({ sql: 'BEGIN', params: [] }); },
    async commit() { log.push({ sql: 'COMMIT', params: [] }); },
    async rollback() { log.push({ sql: 'ROLLBACK', params: [] }); },
    async query(sql, params = []) {
      log.push({ sql, params });
      const rule = rules.find(([pattern]) => pattern.test(sql));
      return rule ? rule[1](params) : [[]];
    },
  };
}

const SAVE_RULES = [
  [/MAX\(USERNAMEID\)/, () => [[{ USERNAMEID: null }]]],
  [/INFORMATION_SCHEMA\.COLUMNS/, (params) => [params[0] === 'generate_agency_letter'
    ? [{ COLUMN_NAME: 'LP_DP' }, { COLUMN_NAME: 'PORT' }]
    : [{ COLUMN_NAME: 'PORT' }]]],
  [/^INSERT INTO generate_agency_letter(_tc)? \(/, () => [{ insertId: 7 }]],
];

const PAYLOAD = {
  comId: '318',
  portType: 'TC',
  portId: '4889',
  randomId: '93761',
  vendorId: 'PA0001',
  letterType: 'pda',
  submitId: 1,
  date: '03-12-2026',
  username: 'ISS-03122026',
  password: 'secret',
  etaDate1: '06-12-2026 09:30',
  entities: [{ entity: '2', name: 'Port Desk', email: 'desk@example.com' }],
  bunkers: [{ bunkerPort: '4889', grade: 'VLSFO', supplier: 'Shell', physical: 'Barge', quantity: '250' }],
};

const insertOf = (db, table) => db.log.find((entry) => new RegExp(String.raw`^INSERT INTO ${table}\s+\(`).test(entry.sql));

describe('agency letter save writes to the store it is given', () => {
  it('writes a TC letter, its entities and bunkers only to the TC tables', async () => {
    const db = fakeDb(SAVE_RULES);
    const result = await saveAgencyLetterOn(db, getLetterStore('tc'), PAYLOAD);

    assert.deepEqual(result, { msg: 0, genAgencyId: 7, submitId: 1 });
    assert.doesNotMatch(db.sql(), /generate_agency_letter(?!_tc)/);

    const header = insertOf(db, 'generate_agency_letter_tc');
    const columns = header.sql.match(/\(([^)]*)\)/)[1].split(',').map((name) => name.trim());
    const valueOf = (name) => header.params[columns.indexOf(name)];
    assert.equal(valueOf('PORT'), 'TC');
    assert.equal(valueOf('PORTID'), 4889);
    assert.equal(valueOf('PORT_OF_CALL'), '4889');
    assert.equal(valueOf('KIND_ATTN_TO'), 'pda');
    assert.equal(valueOf('USERNAMEID'), '001');
    assert.ok(!columns.includes('LP_DP'), 'TC header has no LP_DP column');

    const entity = insertOf(db, 'generate_agency_letter_tc_slave1');
    assert.match(entity.sql, /\(GEN_AGENCY_TC_ID, ENTITY, ENTITY_NAME, EMAILID\)/);
    assert.deepEqual(entity.params, [7, '2', 'Port Desk', 'desk@example.com']);

    const bunker = insertOf(db, 'generate_agency_letter_tc_slave2');
    assert.match(bunker.sql, /\(GEN_AGENCY_TC_ID, GRADE, SUPPLIER, PHYSICAL, QUANTITY, BUNKERPORT\)/);
    assert.deepEqual(bunker.params, [7, 'VLSFO', 'Shell', 'Barge', '250', '4889']);
  });

  it('keeps Spot letters in the Spot tables with the LP_DP flag', async () => {
    const db = fakeDb(SAVE_RULES);
    await saveAgencyLetterOn(db, getLetterStore('spot'), { ...PAYLOAD, portType: 'LP' });

    assert.doesNotMatch(db.sql(), /generate_agency_letter_tc/);
    const header = insertOf(db, 'generate_agency_letter');
    const columns = header.sql.match(/\(([^)]*)\)/)[1].split(',').map((name) => name.trim());
    assert.ok(columns.includes('LP_DP'));
    assert.ok(!columns.includes('PORT_OF_CALL'));
    assert.match(insertOf(db, 'generate_agency_letter_slave1').sql, /\(GEN_AGENCY_ID, ENTITY,/);
    assert.match(insertOf(db, 'generate_agency_letter_slave2').sql, /\(GEN_AGENCY_ID, GRADE,/);
  });

  it('rejects a letter type already saved for the port call and rolls back', async () => {
    const db = fakeDb([
      ...SAVE_RULES,
      [/KIND_ATTN_TO = \?/, () => [[{ GEN_AGENCY_TC_ID: 3 }]]],
    ]);
    await assert.rejects(
      saveAgencyLetterOn(db, getLetterStore('tc'), PAYLOAD),
      { status: 409, msg: 3 },
    );
    assert.equal(db.log.at(-1).sql, 'ROLLBACK');
    assert.equal(insertOf(db, 'generate_agency_letter_tc'), undefined);
  });
});

describe('agency letter delete', () => {
  it('deletes a TC letter by its own key and never touches Spot load-port costs', async () => {
    const db = fakeDb([[/^DELETE FROM generate_agency_letter_tc WHERE/, () => [{ affectedRows: 1 }]]]);
    await deleteAgencyLetterOn(db, getLetterStore('tc'), 5);

    assert.doesNotMatch(db.sql(), /loadport_cost|generate_agency_letter(?!_tc)/);
    assert.match(db.sql(), /DELETE FROM generate_agency_letter_tc_slave1 WHERE GEN_AGENCY_TC_ID = \?/);
    assert.match(db.sql(), /DELETE FROM generate_agency_letter_tc_slave2 WHERE GEN_AGENCY_TC_ID = \?/);
  });

  it('unlinks the Spot load-port cost with a Spot letter', async () => {
    const db = fakeDb([
      [/FROM loadport_cost_master/, () => [[{ LP_COST_ID: 9 }]]],
      [/^DELETE FROM generate_agency_letter WHERE/, () => [{ affectedRows: 1 }]],
    ]);
    await deleteAgencyLetterOn(db, getLetterStore('spot'), 5);
    assert.match(db.sql(), /DELETE FROM loadport_cost_master WHERE LP_COST_ID = \?/);
  });
});

describe('letter store registry', () => {
  it('rejects an unknown profile', () => {
    assert.throws(() => getLetterStore('bulk'), { status: 400 });
  });
});

/** Answers the lookups the port builder makes for FUGA's TC port call at Singapore. */
function portBuilderDb({ savedLetters = [] } = {}) {
  return fakeDb([
    [/FROM port_master WHERE PortId/, () => [[{ PortName: 'Singapore' }]]],
    [/FROM vendor_master/, () => [[{
      CODE: 'PA0001', NAME: 'ISS GREECE', STREET_2: 'Ops Desk', EMAILID: 'ops@iss.example',
    }]]],
    [/FROM generate_agency_letter_tc g/, () => [savedLetters]],
    [/FROM generate_agency_letter_tc\s+WHERE COMID/, () => [savedLetters.slice(0, 1)]],
    [/FROM generate_agency_letter_tc_slave1/, () => [[{ entity: '2', name: 'Saved Desk', email: 'saved@iss.example' }]]],
  ]);
}

describe('TC port builder', () => {
  const ctx = {
    comId: '318',
    noonReports: [{ portName: 'Singapore', eta: '06-12-2026 09:30', reportedAt: 1 }],
  };
  const candidate = {
    portType: 'TC', portId: 4889, randomId: 93761, qty: '', agentCode: 'PA0001',
  };

  it('builds a fresh port call with vendor and noon-report defaults', async () => {
    const port = await buildLetterPort(portBuilderDb(), getLetterStore('tc'), ctx, candidate);

    assert.equal(port.key, 'TC-4889-93761');
    assert.equal(port.tabLabel, 'TC-Singapore');
    assert.equal(port.portType, 'TC');
    assert.equal(port.portId, '4889');
    assert.equal(port.randomId, '93761');
    assert.equal(port.agentCode, 'PA0001');
    assert.equal(port.agentName, 'ISS GREECE (PA0001)');
    assert.equal(port.etaNoon, '06-12-2026 09:30');
    assert.equal(port.etaFixture, '');
    assert.match(port.defaultUsername, /^ISS-/);
    assert.deepEqual(port.entities, [{ entity: '2', name: 'Ops Desk', email: 'ops@iss.example' }]);
    assert.equal(port.letter, null);
    assert.deepEqual(port.records, []);
    assert.equal(port.locked, false);
  });

  it('reads saved letters from the TC tables and reports the TC key as the record id', async () => {
    const db = portBuilderDb({
      savedLetters: [{
        GEN_AGENCY_TC_ID: 5,
        DATE: '2026-12-03',
        PORT: 'TC',
        PORTID: 4889,
        RANDOMID: 93761,
        VENDORID: 'PA0001',
        KIND_ATTN_TO: 'voyage',
        STATUS: 1,
        USERNAME: 'ISS-03122026',
        PASSWORD: 'secret',
        portName: 'Singapore',
        vendorName: 'ISS GREECE',
      }],
    });
    const port = await buildLetterPort(db, getLetterStore('tc'), ctx, candidate);

    assert.equal(port.letter.genAgencyId, 5);
    assert.equal(port.letter.username, 'ISS-03122026');
    assert.equal(port.records[0].genAgencyId, 5);
    assert.equal(port.records[0].letterType, 'voyage');
    assert.equal(port.records[0].portType, 'TC');
    assert.deepEqual(port.entities, [{ entity: '2', name: 'Saved Desk', email: 'saved@iss.example' }]);
    assert.doesNotMatch(db.sql(), /generate_agency_letter(?!_tc)/);
  });
});

describe('TC letter PDF voyage facts', () => {
  it('lists every saved port call in the order added, with the charterer and the letter ETA', async () => {
    const db = fakeDb([
      [/GROUP BY g\.PORTID/, () => [[
        { PORTID: 4889, VENDORID: 'PA0001', ETA: '2026-12-06 09:30:00', portName: 'Singapore', agentName: 'ISS GREECE' },
        { PORTID: 1638, VENDORID: 'CH0012', ETA: '2026-12-07 08:00:00', portName: 'Fujairah', agentName: 'BANCOSTA DUBAI' },
      ]]],
      [/FROM chartering_estimate_tc_master/, () => [[{ TCOUTID: 564, VESSEL_IMO_ID: 1, CP_DATE1: '2026-02-13', SEL_CHARTERER: 'CH1058' }]]],
      [/FROM chartering_estimate_tc_compare/, () => [[{ MESSAGE: '26-009' }]]],
      [/FROM vendor_master/, (params) => [params[0] === 'CH1058' ? [{ CODE: 'CH1058', NAME: 'ARROWCOM SHIPPING' }] : []]],
    ]);
    const letter = { COMID: 318, PORTID: 1638, VENDORID: 'CH0012', ETA_DATE1: '2026-12-08 20:00:00' };

    const voyage = await tcPdfVoyage(db, letter, { portName: 'Fujairah', agentName: 'BANCOSTA DUBAI' });

    assert.equal(voyage.chartererName, 'ARROWCOM SHIPPING');
    assert.equal(voyage.nomId, '26-009');
    assert.equal(voyage.portsSummary, 'Singapore / Fujairah');
    assert.deepEqual(voyage.portRotation.map((row) => [row.port, row.agent]), [
      ['Singapore', 'ISS GREECE'],
      ['Fujairah', 'BANCOSTA DUBAI'],
    ]);
    assert.match(voyage.portRotation[1].eta, /^08-12-2026 20:00/);
    assert.match(voyage.portRotation[0].eta, /^06-12-2026 09:30/);
    assert.match(db.sql(), /FROM generate_agency_letter_tc g/);
  });
});
