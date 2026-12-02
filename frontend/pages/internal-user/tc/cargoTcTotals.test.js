import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calcTcTotals, hireRateForOffHireEvent, resolveXRate } from '../../../services/tcEstimates.js';

describe('frontend calcTcTotals', () => {
  it('matches PHP hire/commission/profit formulas', () => {
    const totals = calcTcTotals({
      tcDays: 10,
      dailyGrossHire: 10000,
      addCommPct: 2,
      brokerCommPct: 1,
      lessOffHire: 1000,
      cve: 500,
      otherIncome: 250,
      totalExp: 5000,
      delHfoMt: 10,
      delHfoUsd: 100,
      delMgoMt: 0,
      delMgoUsd: 0,
      reDelHfoMt: 5,
      reDelHfoUsd: 100,
      reDelMgoMt: 0,
      reDelMgoUsd: 0,
      utilisationDays: 10,
    });
    assert.equal(totals.hireIncome, '100000.00');
    assert.equal(totals.nettHire, '97000.00');
    assert.equal(totals.nettRev, '97000.00');
    assert.equal(totals.bunkerDiffAmt, '500.00');
    assert.equal(totals.totalRev, '97250.00');
    assert.equal(totals.voyageEarn, '92250.00');
    assert.equal(totals.profitPerDay, '9225.00');
    assert.equal(totals.netTcDays, '10');
    assert.equal(totals.netHirePerDay, '9700.00');
  });

  it('overrides stale hire days when del/redel dates are present', () => {
    const totals = calcTcTotals({
      hirePeriods: [
        { delDate: '01-02-2026 00:00', reDelDate: '11-02-2026 00:00', days: '99', hireRate: '1000' },
      ],
      addCommPct: 0,
      brokerCommPct: 0,
      otherIncome: 0,
      totalExp: 0,
      offHires: [],
    });
    assert.equal(totals.tcDays, '10');
    assert.equal(totals.hireIncome, '10000.00');
  });

  it('includes off-hire bunker amounts in lessOffHire', () => {
    const totals = calcTcTotals({
      tcDays: 10,
      dailyGrossHire: 10000,
      addCommPct: 0,
      brokerCommPct: 0,
      otherIncome: 0,
      totalExp: 0,
      offHires: [{
        days: '1',
        hireRate: '10000',
        bunkers: [{ qty: '5', price: '600' }],
      }],
    });
    assert.equal(totals.lessOffHire, '13000.00');
  });

  it('treats empty cveMonth as zero CVE (PHP txtCVEM == "")', () => {
    const totals = calcTcTotals({
      hirePeriods: [
        { delDate: '01-01-2026 00:00', reDelDate: '11-01-2026 00:00', hireRate: '10000' },
      ],
      addCommPct: 0,
      brokerCommPct: 0,
      cveMonth: '',
      cve: 99999,
      otherIncome: 0,
      totalExp: 0,
      offHires: [],
    });
    assert.equal(totals.cve, '0.00');
    assert.equal(totals.utilisationDays, '10');
  });

  it('adds monthly CVE to voyage revenue while leaving hire at zero', () => {
    const totals = calcTcTotals({
      hirePeriods: [
        { delDate: '08-11-2026 00:00', reDelDate: '05-12-2026 05:01', hireRate: '0' },
      ],
      offHires: [
        { from: '09-11-2026 00:00', to: '09-11-2026 05:00', hireRate: '0' },
      ],
      cveMonth: '2000',
      exchangeRate: '1',
    });

    assert.equal(totals.netTcDays, '27.0007');
    assert.equal(totals.cve, '1800.05');
    assert.equal(totals.nettHire, '0.00');
    assert.equal(totals.netHirePerDay, '0.00');
    assert.equal(totals.totalRev, '1800.05');
    assert.equal(totals.profitPerDay, '66.67');
  });

  it('does not reduce utilisation when off-hire To is missing', () => {
    const totals = calcTcTotals({
      hirePeriods: [
        { delDate: '01-01-2026 00:00', reDelDate: '11-01-2026 00:00', hireRate: '10000' },
      ],
      addCommPct: 0,
      brokerCommPct: 0,
      cveMonth: '',
      otherIncome: 0,
      totalExp: 0,
      offHires: [{ days: '2', hireRate: '5000', from: '02-01-2026 00:00', to: '' }],
    });
    assert.equal(totals.utilisationDays, '10');
    assert.equal(totals.lessOffHire, '10000.00');
  });

  it('matches full PHP getFinalCalculation walkthrough', () => {
    const totals = calcTcTotals({
      hirePeriods: [
        { delDate: '01-01-2026 00:00', reDelDate: '11-01-2026 00:00', hireRate: '10000' },
      ],
      addCommPct: 2,
      brokerCommPct: 1,
      ballastBonus: 5000,
      cveMonth: 3000,
      ilohcAmt: 100,
      otherIncome: 250,
      totalExp: 5000,
      deliveryBunkers: [{ qty: 10, price: 100 }],
      redeliveryBunkers: [{ qty: 5, price: 100 }],
      offHires: [{
        from: '02-01-2026 00:00',
        to: '04-01-2026 00:00',
        hireRate: '10000',
        bunkers: [
          { qty: '10', price: '500' },
          { qty: '2', price: '750' },
        ],
      }],
    });
    assert.equal(totals.totalRev, '70500.00');
    assert.equal(totals.voyageEarn, '65500.00');
    assert.equal(totals.profitPerDay, '8187.50');
    assert.equal(totals.hireIncome, '100000.00');
    assert.equal(totals.netTcDays, '8');
    assert.equal(totals.netHirePerDay, '12731.25');
  });

  it('resolveXRate is a pure multiplier including 0', () => {
    assert.equal(resolveXRate('1.25'), 1.25);
    assert.equal(resolveXRate(0), 0);
    assert.equal(resolveXRate(''), 0);
  });

  it('multiplies hire-currency totals by exchangeRate and leaves bunkers alone', () => {
    const base = {
      hirePeriods: [
        { delDate: '01-01-2026 00:00', reDelDate: '11-01-2026 00:00', hireRate: '10000' },
      ],
      addCommPct: 0,
      brokerCommPct: 0,
      ballastBonus: 1000,
      cveMonth: 3000,
      ilohcAmt: 100,
      otherIncome: 0,
      totalExp: 0,
      deliveryBunkers: [{ qty: 10, price: 100 }],
      redeliveryBunkers: [{ qty: 5, price: 100 }],
      offHires: [{
        from: '02-01-2026 00:00',
        to: '04-01-2026 00:00',
        hireRate: '10000',
        bunkers: [{ qty: '1', price: '50' }],
      }],
    };

    const atOne = calcTcTotals({ ...base, exchangeRate: '1' });
    assert.equal(atOne.hireIncome, '100000.00');
    assert.equal(atOne.ballastBonus, '1000.00');
    // off-hire: 2 days * 10000 + bunker 50 (+ bunker again when From set) = 20000 + 100
    assert.equal(atOne.lessOffHire, '20100.00');

    const atTwo = calcTcTotals({ ...base, exchangeRate: '2' });
    assert.equal(atTwo.hireIncome, '200000.00');
    assert.equal(atTwo.ballastBonus, '2000.00');
    assert.equal(atTwo.ilohcAmt, '200.00');
    // CVE month 3000/30*8 days = 800 * 2 = 1600
    assert.equal(atTwo.cve, '1600.00');
    // off-hire hire 40000 + bunkers 100
    assert.equal(atTwo.lessOffHire, '40100.00');
    // bunker diff stays 500
    assert.equal(atTwo.bunkerDiffAmt, '500.00');

    const atZero = calcTcTotals({ ...base, exchangeRate: '0' });
    assert.equal(atZero.hireIncome, '0.00');
    assert.equal(atZero.ballastBonus, '0.00');
    assert.equal(atZero.ilohcAmt, '0.00');
    assert.equal(atZero.cve, '0.00');
    assert.equal(atZero.lessOffHire, '100.00');
    assert.equal(atZero.bunkerDiffAmt, '500.00');
  });

  it('picks off-hire hire rate from the covering trip period', () => {
    assert.equal(
      hireRateForOffHireEvent({
        from: '05-02-2026 00:00',
        to: '06-02-2026 00:00',
        hirePeriods: [
          { delDate: '01-01-2026 00:00', reDelDate: '31-01-2026 00:00', hireRate: '8000' },
          { delDate: '01-02-2026 00:00', reDelDate: '28-02-2026 00:00', hireRate: '12000' },
        ],
        fallback: '5000',
      }),
      '12000',
    );
    assert.equal(
      hireRateForOffHireEvent({
        from: '10-01-2026 00:00',
        hirePeriods: [
          { delDate: '01-01-2026 00:00', reDelDate: '31-01-2026 00:00', hireRate: '8000' },
          { delDate: '01-02-2026 00:00', reDelDate: '28-02-2026 00:00', hireRate: '12000' },
        ],
        fallback: '5000',
      }),
      '8000',
    );
    assert.equal(
      hireRateForOffHireEvent({
        from: '',
        to: '',
        hirePeriods: [
          { delDate: '01-01-2026 00:00', reDelDate: '31-01-2026 00:00', hireRate: '8000' },
        ],
        fallback: '5000',
      }),
      '8000',
    );
  });
});
