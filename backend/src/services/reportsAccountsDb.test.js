import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { agingDateRange, agingDelayDays, profitabilityAmounts } from './reportsAccountsDb.js';

describe('reportsAccountsDb aging delay (options.php getAgingPayableReport)', () => {
  const runDate = new Date(2026, 2, 1, 15, 30);

  it('counts to the paid date when the invoice is paid, else to today', () => {
    assert.equal(agingDelayDays('2026-01-01', '2026-01-11', runDate), 10);
    assert.equal(agingDelayDays('2026-01-01', null, runDate), 59);
    assert.equal(agingDelayDays(new Date(2026, 0, 1), new Date(2026, 0, 11), runDate), 10);
  });

  it('treats blank, zero and 1970 paid dates as unpaid', () => {
    assert.equal(agingDelayDays('2026-01-01', '', runDate), 59);
    assert.equal(agingDelayDays('2026-01-01', '0000-00-00', runDate), 59);
    assert.equal(agingDelayDays('2026-01-01', '1970-01-01', runDate), 59);
  });

  it('rounds part days up and uses the absolute difference', () => {
    assert.equal(agingDelayDays('2026-01-01 10:00:00', null, new Date(2026, 0, 11, 9)), 10);
    assert.equal(agingDelayDays('2026-03-05', null, runDate), 4);
  });

  it('returns blank without an invoice date', () => {
    assert.equal(agingDelayDays('', '2026-01-11', runDate), '');
  });
});

describe('reportsAccountsDb aging day windows (getDaysSection 1-5)', () => {
  const runDate = new Date(2026, 2, 1, 9);

  it('maps each selection to the Legacy invoice-date window', () => {
    assert.deepEqual(agingDateRange('1', runDate), { mode: 'all' });
    assert.deepEqual(agingDateRange('2', runDate), { mode: 'between', from: '2026-01-30', to: '2026-03-01' });
    assert.deepEqual(agingDateRange('3', runDate), { mode: 'between', from: '2025-12-31', to: '2026-01-30' });
    assert.deepEqual(agingDateRange('4', runDate), { mode: 'between', from: '2025-12-01', to: '2025-12-31' });
    assert.deepEqual(agingDateRange('5', runDate), { mode: 'before', from: '2025-12-01' });
  });
});

describe('reportsAccountsDb profitability (options.php getProfitabilityReport)', () => {
  it('adds demurrage to freight and deducts ORC, port, bunker and hire', () => {
    const sheet = {
      REVENUES_FREIGHT: '100000.00',
      TOTAL_ORC_EXP_AMT: '2000.00',
      PORT_EXPENSES: '10000.00',
      BUNKER_EXPENSES: '30000.00',
      HIREAGE_NETT_AMT: '0.00',
      ACTUAL_PL: '99999.00',
    };
    assert.deepEqual(
      profitabilityAmounts(sheet, { DDCDP_NETCOST: '5000.00', DDCLP_NETCOST: null }),
      { earnings: 105000, expense: 42000, net: 63000 },
    );
  });

  it('includes hireage and negative despatch nett cost', () => {
    const sheet = { REVENUES_FREIGHT: 80000, HIREAGE_NETT_AMT: 25000, BUNKER_EXPENSES: 15000 };
    assert.deepEqual(
      profitabilityAmounts(sheet, { DDCDP_NETCOST: -1500, DDCLP_NETCOST: 3000 }),
      { earnings: 81500, expense: 40000, net: 41500 },
    );
  });
});
