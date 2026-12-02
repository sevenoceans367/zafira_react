import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeFreightInvoiceTotals } from './freightInvoiceTotals.js';

const baseForm = {
  grossFreight: '100000',
  percentThereOff: '100',
  brokeragePercent: '0',
  addComPercent: '0',
  gstOnBrokPercent: '0',
  taxApplicable: '2',
  gstVat: '1',
  exchangeRate: '1',
};

describe('invoice.php getAmountThereOff parity', () => {
  it('charges brokerage, add comm and GST on brokerage on checked demurrage (SOC-01)', () => {
    const totals = computeFreightInvoiceTotals({
      form: { ...baseForm, brokeragePercent: '2.5', addComPercent: '1.25', gstOnBrokPercent: '18' },
      demRows: [{ checked: true, amount: '10000' }, { checked: false, amount: '5000' }],
    });
    assert.equal(totals.brokerage, 2750);
    assert.equal(totals.addCom, 1375);
    assert.equal(totals.gstOnBrok, 495);
    assert.equal(totals.netPayable, 105380);
  });

  it('adds negative dispatch without commission', () => {
    const totals = computeFreightInvoiceTotals({
      form: { ...baseForm, brokeragePercent: '2.5' },
      demRows: [{ checked: true, amount: '-4000' }],
    });
    assert.equal(totals.brokerage, 2500);
    assert.equal(totals.netPayable, 93500);
  });

  it('keeps PA0001 adjustments out of the payable and shows them as previous adjustment (SOC-02)', () => {
    const orcCodeById = new Map([['31', 'PA0001'], ['32', 'DA0001']]);
    const totals = computeFreightInvoiceTotals({
      form: baseForm,
      adjAddRows: [{ orcId: '31', amount: '5000' }],
      orcCodeById,
    });
    assert.equal(totals.netPayable, 100000);
    assert.equal(totals.previousAdjustment, 5000);
    assert.equal(totals.payableAfterPreviousAdjustment, 105000);

    const legacyCode = computeFreightInvoiceTotals({
      form: baseForm,
      adjAddRows: [{ orcId: 'PA0001', amount: '5000' }, { orcId: '32', amount: '1000' }],
      adjSubRows: [{ orcId: '31', amount: '2000' }],
      orcCodeById,
    });
    // Legacy resets the running PA0001 add sum on the later non-PA0001 row: only the less row is excluded.
    assert.equal(legacyCode.netPayable, 106000);
    assert.equal(legacyCode.previousAdjustment, -2000);

    const plain = computeFreightInvoiceTotals({ form: baseForm, adjAddRows: [{ orcId: '32', amount: '5000' }], orcCodeById });
    assert.equal(plain.netPayable, 105000);
    assert.equal(plain.previousAdjustment, null);
  });

  it('takes approved invoice amounts off after tax, keeping tax on the full payable (SOC-03)', () => {
    const totals = computeFreightInvoiceTotals({
      form: { ...baseForm, taxApplicable: '1', gstVat: '1', sgstPercent: '9', cgstPercent: '9', exchangeRate: '2' },
      priorPaid: 40000,
    });
    assert.equal(totals.netPayable, 100000);
    assert.equal(totals.sgstAmount, 9000);
    assert.equal(totals.cgstAmount, 9000);
    assert.equal(totals.netPayableTax, 78000);
    assert.equal(totals.exchanged, 156000);
  });
});
