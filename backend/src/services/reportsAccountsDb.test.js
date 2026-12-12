import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { agingDateRange, agingDelayDays, genericFinanceAgingQuery } from './reportsAccountsDb.js';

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
    assert.equal(agingDelayDays('2026-01-01 00:00:00', '2026-01-02 01:00:00', runDate), 2);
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

describe('reportsAccountsDb Aging Receivables Generic Finances query', () => {
  // generic_invoice_master date columns: INVOICE_DATE, DUE_DATE, EXCHANGE_DATE, P_DATE. There is no DATE.
  const datedWindows = [
    { mode: 'between', from: '2026-01-30', to: '2026-03-01' },
    { mode: 'before', from: '2025-12-01' },
  ];

  it('filters a day window on INVOICE_DATE, never on a bare DATE column', () => {
    for (const range of datedWindows) {
      const { sql } = genericFinanceAgingQuery({ spotCoa: '1', selBType: '3', vendor: 'V1', range });
      assert.match(sql, /AND INVOICE_DATE (BETWEEN \? AND \?|< \?)$/);
      assert.doesNotMatch(sql, /AND DATE\b/);
    }
  });

  it('orders the parameters as contract type, business type, vendor, dates', () => {
    const query = genericFinanceAgingQuery({ spotCoa: '2', selBType: '3', vendor: 'V1', range: datedWindows[0] });
    assert.deepEqual(query.params, ['2', '3', 'V1', '2026-01-30', '2026-03-01']);
    const all = genericFinanceAgingQuery({ spotCoa: '1', selBType: '', vendor: '', range: { mode: 'all' } });
    assert.deepEqual(all.params, ['1']);
    assert.doesNotMatch(all.sql, /BUSINESSTYPEID|VENDOR = |BETWEEN/);
  });
});
