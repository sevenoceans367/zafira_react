import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeHireStatementTotals, offhireFigures } from './hireStatementTotals.js';

const tenDays = { dailyRate: 10000, hireFrom: '01-01-2024 00:00', hireTo: '11-01-2024 00:00' };
const twoDaysOff = (overrides = {}) => ({
  offFrom: '03-01-2024 00:00',
  offTo: '05-01-2024 00:00',
  percent: '100',
  days: '',
  hireRate: '10000',
  ...overrides,
});

function totals({ hireDayRows = [tenDays], offhireRows = [], form = {} } = {}) {
  return computeHireStatementTotals({
    form: { chkOffhire: true, cve: '0', addCommPer: '0', broCommPer: '0', ...form },
    hireDayRows,
    offhireRows,
  });
}

describe('invoice_hire.php getFullClaculation parity', () => {
  it('takes one off-hire off every hire row at the same daily rate (HS-01)', () => {
    const result = totals({
      hireDayRows: [
        { dailyRate: 10000, hireFrom: '01-01-2024 00:00', hireTo: '06-01-2024 00:00' },
        { dailyRate: 10000, hireFrom: '06-01-2024 00:00', hireTo: '11-01-2024 00:00' },
      ],
      offhireRows: [twoDaysOff()],
    });
    assert.deepEqual(result.hireRows.map((row) => row.invDays), ['3.00000', '3.00000']);
    assert.equal(result.finalAmt, 60000);
  });

  it('charges CVE on the days left after off-hire (HS-02)', () => {
    const result = totals({ offhireRows: [twoDaysOff()], form: { cve: '3650' } });
    assert.equal(result.cveAmt, 960);
    assert.equal(result.finalAmt, 80960);
  });

  it('applies address commission and brokerage to the hire after off-hire (HS-03)', () => {
    const result = totals({ offhireRows: [twoDaysOff()], form: { addCommPer: '3.75', broCommPer: '1.25' } });
    assert.equal(result.addCommAmt, 3000);
    assert.equal(result.broCommAmt, 1000);
    assert.equal(result.finalAmt, 76000);
  });

  it('does not deduct an off-hire at a different daily rate (HS-04)', () => {
    const result = totals({ offhireRows: [twoDaysOff({ hireRate: '8000' })] });
    assert.equal(result.offhire[0].amount, 16000);
    assert.equal(result.finalAmt, 100000);
  });

  it('subtracts off-hire bunker cost from the payable (HS-05)', () => {
    const result = totals({
      offhireRows: [twoDaysOff({ offFrom: '', offTo: '', percent: '0', bunkerRows: [{ bunkerId: '3', qty: '10', price: '650' }] })],
    });
    assert.equal(result.ownerBunker, 6500);
    assert.equal(result.finalAmt, 93500);
  });

  it('reads a blank off-hire percent as 0 (HS-06)', () => {
    const figures = offhireFigures(twoDaysOff({ percent: '' }));
    assert.equal(figures.amount, 0);
    assert.equal(figures.fieldDays, '0.00000');
    assert.equal(totals({ offhireRows: [twoDaysOff({ percent: '' })] }).finalAmt, 100000);
  });

  it('removes typed (undated) off-hire days × % from the matching hire row', () => {
    const result = totals({ offhireRows: [twoDaysOff({ offFrom: '', offTo: '', days: '4', percent: '50' })] });
    assert.equal(result.hireRows[0].invDays, '8.00000');
    assert.equal(result.finalAmt, 80000);
  });

  it('ignores off-hire rows when the off-hire box is unticked', () => {
    const result = computeHireStatementTotals({
      form: { chkOffhire: false },
      hireDayRows: [tenDays],
      offhireRows: [twoDaysOff({ bunkerRows: [{ qty: '10', price: '650' }] })],
    });
    assert.equal(result.finalAmt, 100000);
  });
});
