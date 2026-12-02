import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  cancelCoa,
  createCargoRelet,
  createCoa,
  getCoaLookups,
  getCoaNominations,
  listCargoRelets,
  listCoaOpsVoyages,
  listRunningCoas,
  moveVoyageToHistory,
  moveVoyageToPostOps,
} from './coaService.js';
import { RELET_INTAKE_FIELDS, reletIntakeValues } from './coaDb.js';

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
    assert.equal(inOps.records[0].canMoveToHistory, false);
    assert.equal(postOps.records[0].canMoveToHistory, true);
  });

  it('moves a Post Ops voyage to history in mock mode (Legacy completeVoyageEntry msg=3)', async () => {
    const result = await moveVoyageToHistory(501);
    assert.equal(result.msg, 3);
  });

  it('saves the Legacy cargo relet intake columns with getCheckNullVal blanks as 0', () => {
    assert.deepEqual(RELET_INTAKE_FIELDS.map(([, column]) => column), [
      'SUMMER_DWT_MT', 'SUMMER_DWT_LT', 'SUMMER_DRAFT_M', 'SUMMER_DRAFT_FT', 'TPI_MT_INCH', 'TPI_LT_INCH',
      'TPC_MT', 'TPC_LT', 'CONSTANTS_MT', 'CONSTANTS_LT', 'GRAIN_CAP_CBM', 'GRAIN_CAP_CFT',
      'ALLOWED_DRAFT_M', 'BUNKER_ROB_MT', 'CARGO_INTAKE_MT', 'SF_CBM_MT', 'SF_CFT_MT', 'CARGO_LOADABLE_MT',
    ]);
    const values = reletIntakeValues({
      summerDwtMt: '82000',
      summerDraftM: ' 14.45 ',
      allowedDraftM: '',
      cargoIntakeMt: 'NaN',
      sfCbftMt: '45',
    });
    assert.equal(values.length, 18);
    assert.equal(values[0], '82000');
    assert.equal(values[2], '14.45');
    assert.equal(values[12], 0);
    assert.equal(values[14], 0);
    assert.equal(values[16], '45');
    assert.equal(values[17], 0);
  });

  it('moves voyage to post ops in mock mode', async () => {
    const result = await moveVoyageToPostOps(501);
    assert.equal(result.msg, 0);
  });
});
