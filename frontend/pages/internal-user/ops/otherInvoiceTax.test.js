import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { applyGstExclusivity, defaultTaxApplicable, gstLocks } from './otherInvoiceTax.js';

function afterTax({ taxApplicable, sgstPercent, cgstPercent, igstPercent }, net) {
  if (taxApplicable !== '1') return net;
  const pct = Number(sgstPercent || 0) + Number(cgstPercent || 0) + Number(igstPercent || 0);
  return net + (net * pct) / 100;
}

describe('invoice_others.php tax parity', () => {
  it('starts a new invoice with GST/VAT Applicable = Yes (OI-01)', () => {
    assert.equal(defaultTaxApplicable(false), '1');
    assert.equal(defaultTaxApplicable(true), '2');
    const form = { taxApplicable: defaultTaxApplicable(false), sgstPercent: '9', cgstPercent: '9', igstPercent: '' };
    assert.equal(afterTax(form, 100000), 118000);
  });

  it('clears SGST/CGST when IGST is set, and IGST when SGST or CGST is set (OI-02)', () => {
    const stacked = applyGstExclusivity({ taxApplicable: '1', sgstPercent: '9', cgstPercent: '9', igstPercent: '18' });
    assert.deepEqual(
      { sgst: stacked.sgstPercent, cgst: stacked.cgstPercent, igst: stacked.igstPercent },
      { sgst: '0', cgst: '0', igst: '18' },
    );
    assert.equal(afterTax(stacked, 100000), 118000);

    const local = applyGstExclusivity({ sgstPercent: '9', cgstPercent: '', igstPercent: '' });
    assert.equal(local.igstPercent, '0');
    assert.deepEqual(gstLocks(local), { sgstCgstLocked: false, igstLocked: true });
    assert.deepEqual(gstLocks(stacked), { sgstCgstLocked: true, igstLocked: false });
  });
});
