import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { applyEstimateCalculations } from './estimateCalculations.js';
import { toFormState } from './estimateDetail.constants.js';

// A saved estimate keeps the freight it was saved with until the user switches its freight mode.
// Shapes copied from two prod estimates whose freight sits outside their saved mode.
const calc = (form) => applyEstimateCalculations(form, {});

// FCAID 78: Single + Lump Sum flag, lump sum 0, the money in the World Scale row (30000 × 7 × 550%).
const saved78 = {
  id: '78', estimateType: 2, tankType: '1', chkLumpsum: 1, lumpsum: '0.00', lumpsumQty: '0.000',
  freightGross: '1155000.0000',
  tankerWsRows: [{ id: 'w1', minCargoQty: '30000', minFlatRate: '7', minWs: '550', oveCargoQty: '0', oveFlatRate: '0', oveWs: '0' }],
};
// FCAID 92: Multiple with empty cargo rows, the money in the Lump Sum fields.
const saved92 = {
  id: '92', estimateType: 2, tankType: '2', chkLumpsum: 0, lumpsum: '1000000.00', lumpsumQty: '7000.000',
  freightGross: '1000000.0000', cargoQuantity: '7000.000',
};

describe('saved estimates keep their freight until the mode is switched', () => {
  it('opens FCAID 78 with its World Scale freight', () => {
    const f = calc(toFormState(saved78));
    assert.equal(Number(f.freightGross), 1155000);
    assert.equal(Number(calc(f).freightGross), 1155000);
  });

  it('opens FCAID 92 with its Lump Sum freight', () => {
    const f = calc(toFormState(saved92));
    assert.equal(Number(f.freightGross), 1000000);
    assert.equal(Number(calc(f).freightGross), 1000000);
  });

  it('switching the mode uses only the selected mode, and stays that way after switching back', () => {
    const opened = calc(toFormState(saved92));
    const single = calc({ ...opened, tankType: '1', chkLumpsum: true });
    assert.equal(Number(single.freightGross), 1000000);
    const ws = calc({ ...single, chkLumpsum: false });
    assert.equal(Number(ws.freightGross || 0), 0, 'World Scale with empty rows gives 0');
    const multiple = calc({ ...ws, tankType: '2' });
    assert.equal(Number(multiple.freightGross || 0), 0, 'Multiple with empty cargo rows gives 0');
    assert.equal(multiple._savedFreightMode, null);
  });

  it('a new estimate (no id) uses the per-mode calculation from the start', () => {
    const fresh = toFormState({ estimateType: 2, tankType: '1', chkLumpsum: 1, lumpsum: '50000', lumpsumQty: '1000' });
    assert.equal(fresh._savedFreightMode, undefined);
    const ws = calc({ ...calc(fresh), chkLumpsum: false });
    assert.equal(Number(ws.freightGross || 0), 0);
  });
});
