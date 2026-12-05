import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { agingAmountText, agingBucket, legacyNumberFormat, vendorOptionLabel } from './agingReport.js';

describe('Aging Report display parity (getNumberFormat)', () => {
  it('formats with commas and two decimals', () => {
    assert.equal(legacyNumberFormat('125000'), '125,000.00');
    assert.equal(legacyNumberFormat(1234.5), '1,234.50');
    assert.equal(legacyNumberFormat('0.00'), '0.00');
  });

  it('wraps negatives in parentheses like the PHP helper', () => {
    assert.equal(legacyNumberFormat('-2500.75'), '( 2,500.75 )');
  });

  it('leaves blank values blank', () => {
    assert.equal(legacyNumberFormat(''), '');
    assert.equal(legacyNumberFormat(null), '');
  });

  it('suffixes the Generic Finances currency', () => {
    assert.equal(agingAmountText('1500', 'USD'), '1,500.00 USD');
    assert.equal(agingAmountText('1500'), '1,500.00');
  });
});

describe('Aging Report delay bucket', () => {
  it('uses the Days Selection windows', () => {
    assert.equal(agingBucket(0), '0-30');
    assert.equal(agingBucket(30), '0-30');
    assert.equal(agingBucket(31), '31-60');
    assert.equal(agingBucket(90), '61-90');
    assert.equal(agingBucket(91), '90+');
    assert.equal(agingBucket(''), '');
  });
});

describe('Aging Report vendor option', () => {
  it('shows "NAME ( CODE )" like getVendorListNewUpdate', () => {
    assert.equal(vendorOptionLabel({ id: 'V001', name: 'Port Agent Co' }), 'Port Agent Co ( V001 )');
  });
});
