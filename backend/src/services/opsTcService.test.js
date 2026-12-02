import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  __resetOpsTcMockForTests,
  createOpsTcCostSheet,
  deactivateOpsTcEntry,
  finaliseVoyageFixturesTc,
  listFinalisedVoyageFixturesTc,
  listHistoryAtGlanceTc,
  listInOpsAtGlanceTc,
  listPostOpsAtGlanceTc,
  listYearUpdationTc,
  moveOpsTcToHistory,
  moveOpsTcToPostOps,
  updateOpsTcOperator,
  updateTcUpdateOnDate,
} from './opsTcService.js';
import {
  POST_OPS_TC_FAILED_MESSAGE,
  canAddTcCostSheet,
  postOpsTcCheckMessage,
  postOpsTcChecks,
} from './opsTcDb.js';

describe('TC Post Ops gate (options.php validatePostOpsForTc id=128)', () => {
  const complete = {
    slave1: { TC_SLAVE1ID: 1, TTL_REV_VENDOR: '15', TC_FINAL_HIERAGE_VENDOR: '22' },
    slave8: { DEL_DATE: null, RE_DEL_DATE: new Date(2026, 0, 5), HIRE_RATE: '12500.00' },
    delBunkerCount: '1',
    redelBunkerCount: '2',
    slave2: { TC_DELIVERY_DATE: new Date(2026, 0, 1), TC_REDELIVERY_DATE: null, TC_RATE: '11000' },
  };

  it('passes when every Legacy mandatory item is present (Del OR ReDel date)', () => {
    assert.ok(postOpsTcChecks(complete).every((check) => check.ok));
  });

  it('lists the eight items in the in_ops_tc.php alert order with pass/fail marks', () => {
    const checks = postOpsTcChecks({
      ...complete,
      slave1: { ...complete.slave1, TC_FINAL_HIERAGE_VENDOR: '0' },
      redelBunkerCount: 0,
      slave2: null,
    });
    assert.equal(postOpsTcCheckMessage(checks), [
      POST_OPS_TC_FAILED_MESSAGE,
      '✅ Tc Out Vendor',
      '❌ Tc In Vendor',
      '✅ Tc Out Del/ReDel Date',
      '✅ Tc Out Hire Rate',
      '✅ Tc Out Bunker Del',
      '❌ Tc Out Bunker ReDel',
      '❌ Tc In Del/ReDel Date',
      '❌ Tc In Rate',
    ].join('\n'));
  });

  it('uses PHP empty(): "0" fails, "0.00" passes', () => {
    const checks = postOpsTcChecks({
      ...complete,
      slave8: { ...complete.slave8, HIRE_RATE: '0.00' },
      slave2: { ...complete.slave2, TC_RATE: '0' },
    });
    assert.equal(checks[3].ok, true);
    assert.equal(checks[7].ok, false);
  });
});

describe('TC Add Sheet guard (in_ops_tc.php getLatestSheetIDTC / getEstimateDatatc)', () => {
  it('allows the first sheet and a sheet after a submitted (FINAL_STATUS=1) one', () => {
    assert.equal(canAddTcCostSheet(0, undefined), true);
    assert.equal(canAddTcCostSheet(null, undefined), true);
    assert.equal(canAddTcCostSheet(41, '1'), true);
  });

  it('blocks when the last sheet is not submitted to close', () => {
    assert.equal(canAddTcCostSheet(41, '0'), false);
    assert.equal(canAddTcCostSheet(41, undefined), false);
  });
});

describe('opsTcService finalised fixtures', () => {
  beforeEach(() => {
    __resetOpsTcMockForTests();
  });

  it('lists finalised voyage fixtures TC rows', async () => {
    const data = await listFinalisedVoyageFixturesTc({});
    assert.equal(data.recordsTotal, 2);
    assert.equal(data.records[0].tcNo, 'TC-2401');
    assert.equal(data.records[0].canFinalise, true);
    assert.equal(data.records[1].statusLabel, 'Finalised');
  });

  it('finalises selected fixtures with operators', async () => {
    const result = await finaliseVoyageFixturesTc([
      { tcOutId: 501, comId: 9001, operatorId: '2' },
    ]);
    assert.equal(result.msg, 1);
    const after = await listFinalisedVoyageFixturesTc({});
    const row = after.records.find((item) => item.tcOutId === 501);
    assert.equal(row.fixed, true);
    assert.equal(row.statusLabel, 'Finalised');
    assert.equal(row.canFinalise, false);
    assert.equal(row.operatorId, '2');
  });

  it('rejects finalise without selection', async () => {
    await assert.rejects(
      () => finaliseVoyageFixturesTc([]),
      /at least one Fixture/i,
    );
  });

  it('rejects finalise without operator', async () => {
    await assert.rejects(
      () => finaliseVoyageFixturesTc([{ tcOutId: 501, comId: 9001, operatorId: '' }]),
      /Operator/i,
    );
  });
});

describe('opsTcService in ops glance', () => {
  beforeEach(() => {
    __resetOpsTcMockForTests();
  });

  it('lists in-ops TC rows', async () => {
    const data = await listInOpsAtGlanceTc({ selBType: '3', selYear: '2026' });
    assert.equal(data.recordsTotal, 1);
    assert.equal(data.records[0].tcNo, 'TC-2601');
    assert.equal(data.records[0].canMoveToPostOps, true);
  });

  it('updates operator and moves to post ops', async () => {
    await updateOpsTcOperator(9101, '2');
    const moved = await moveOpsTcToPostOps(9101);
    assert.equal(moved.msg, 6);
    const after = await listInOpsAtGlanceTc({});
    assert.equal(after.recordsTotal, 0);
  });

  it('deactivates an in-ops entry', async () => {
    const result = await deactivateOpsTcEntry(9101);
    assert.equal(result.msg, 3);
    const after = await listInOpsAtGlanceTc({});
    assert.equal(after.recordsTotal, 0);
  });

  it('creates a TC cost sheet name', async () => {
    const result = await createOpsTcCostSheet(9101, 'Ops Sheet 1');
    assert.equal(result.msg, 4);
    const data = await listInOpsAtGlanceTc({});
    assert.ok(data.records[0].costSheets.some((sheet) => sheet.name === 'Ops Sheet 1'));
  });

  it('lists post-ops TC rows', async () => {
    const data = await listPostOpsAtGlanceTc({ selBType: '3', selYear: '2026' });
    assert.equal(data.recordsTotal, 1);
    assert.equal(data.records[0].canMoveToHistory, true);
  });

  it('moves post-ops entry to history', async () => {
    await moveOpsTcToPostOps(9101);
    const moved = await moveOpsTcToHistory(9101);
    assert.equal(moved.msg, 3);
    const postOps = await listPostOpsAtGlanceTc({});
    assert.equal(postOps.recordsTotal, 1);
    const history = await listHistoryAtGlanceTc({});
    assert.equal(history.recordsTotal, 2);
  });

  it('lists year updation rows and updates year', async () => {
    const data = await listYearUpdationTc({});
    assert.equal(data.recordsTotal, 1);
    const result = await updateTcUpdateOnDate(9401, '01-06-2026');
    assert.equal(result.updateYear, '01-06-2026');
  });
});
