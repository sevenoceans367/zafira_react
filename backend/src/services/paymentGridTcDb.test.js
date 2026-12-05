import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTcPaymentGridSections, getOwnerRelatedName, otherExpenseTotalPaid, paymentSummarySql, withTcFormLinks,
} from './paymentGridTcDb.js';

/** FUGA (COMID 318) worksheet trip, as stored in chartering_tc_estimate_slave1. */
const FUGA_S1 = {
  TC_SLAVE1ID: 652,
  RANDOMID: 93761,
  TTL_REV_VENDOR: 'CH1058',
  NET_HIRE_AMT: '3050806.43',
  ADD_COMM_VENDOR: 0,
  ADD_COMM_EST: '3.75',
  ADD_COMM_CAL_EST: '117564.26',
  BROKER_COMM_VENDOR: 0,
  BROKER_COMM_EST: '0.00',
  BROKER_COMM_CAL_EST: '0.00',
  TC_FINAL_HIERAGE_VENDOR: 'SO1272',
  TC_FINAL_HIERAGE: '4300483.39',
  UTILISATION_DAY_EST: '232.2257',
};

const VENDORS = new Map([
  ['CH1058', 'ARROWCOM SHIPPING HK LIMITE'],
  ['SO1272', 'XIN HONG AN HOLDING PTE. LTD.'],
  ['BR9', 'Owner Broker Ltd'],
]);

const ALL_AUTHORITIES = { canHireInvoice: true, canHireStatement: true };

function trip(overrides = {}) {
  return {
    s1: FUGA_S1,
    ownerBrokers: [],
    otherIncome: [],
    otherExpense: [
      {
        DESCRIPTION: 'DE0064',
        OTHER_AMT: '1170.98',
        OTHER_EXP_VENDOR: 'SO1272',
        expenseName: 'BAINBRIDGE (OWNERS)',
        ownerName: 'Legal',
        paid: { totalPaid: '1179.89', lastPaidDate: '06-05-2026' },
      },
    ],
    ...overrides,
  };
}

function bySection(sections) {
  return Object.fromEntries(sections.map((section) => [
    section.key,
    section.lines.map((row) => [row.name, row.amount]),
  ]));
}

describe('buildTcPaymentGridSections', () => {
  it('maps a trip onto Contract Finance sections with worksheet amounts', () => {
    const grid = buildTcPaymentGridSections({
      trips: [trip({
        otherIncome: [{ DESCRIPTION: 'Ballast bonus', OTHER_AMT: '5000.00', OTHER_EXP_VENDOR: 'CH1058' }],
        ownerBrokers: [{ TC_SLAVE2ID: 7, BRO_COMM_VENDOR: 'BR9', BROKERAGE_COMM: '1.25', BROKERAGE_COMM_AMT: '55562.22' }],
      })],
      vendorNames: VENDORS,
      authorities: ALL_AUTHORITIES,
    });

    assert.deepEqual(grid.sections.map((section) => section.key), [
      'hire-income', 'other-income', 'commissions', 'ops-costs', 'hireage',
    ]);
    assert.deepEqual(bySection(grid.sections), {
      'hire-income': [['Hire Income', '3168370.69']],
      'other-income': [['Other Income', '5000.00']],
      commissions: [['Address Commission', '117564.26'], ['Charterers side Broker Comm', '0.00']],
      'ops-costs': [['Other Expense', '1170.98']],
      hireage: [['Owners side Brokerage commission', '55562.22'], ['Hire', '4300483.39']],
    });
    assert.equal(grid.totalDays, 232.2257);
  });

  it('carries the Spot line shape with net amount, payments and expense description', () => {
    const { sections } = buildTcPaymentGridSections({
      trips: [trip()],
      vendorNames: VENDORS,
      authorities: ALL_AUTHORITIES,
    });
    const expense = sections.find((section) => section.key === 'ops-costs').lines[0];
    assert.deepEqual(
      { ...expense, actions: expense.actions.map((a) => [a.label, a.enabled, a.migrated, a.href]) },
      {
        key: 'other-expense-652-0',
        name: 'Other Expense',
        description: 'BAINBRIDGE (OWNERS) (Legal)',
        vendorId: 'SO1272',
        vendorName: 'XIN HONG AN HOLDING PTE. LTD.',
        amount: '1170.98',
        netAmount: '1170.98',
        totalPaid: '1179.89',
        lastPaidDate: '06-05-2026',
        actions: [['Invoice', true, false, undefined], ['Payment Advice', true, false, undefined]],
        badges: [],
      },
    );
  });

  it('suffixes line names with the trip number when there is more than one trip', () => {
    const second = trip({ s1: { ...FUGA_S1, TC_SLAVE1ID: 653, UTILISATION_DAY_EST: '10' } });
    const { sections, totalDays } = buildTcPaymentGridSections({
      trips: [trip(), second],
      vendorNames: VENDORS,
      authorities: ALL_AUTHORITIES,
    });
    assert.deepEqual(
      sections.find((section) => section.key === 'hireage').lines.map((row) => row.name),
      ['Hire · Trip 1', 'Hire · Trip 2'],
    );
    assert.equal(totalDays, 242.2257);
  });

  it('offers actions only when the vendor resolves and the user holds the authority', () => {
    const actionsByKey = (grid) => Object.fromEntries(grid.sections.flatMap((section) => (
      section.lines.map((row) => [row.key, row.actions.map((a) => a.label)])
    )));
    const ownerBrokers = [{ TC_SLAVE2ID: 8, BRO_COMM_VENDOR: 'UNKNOWN', BROKERAGE_COMM: '1', BROKERAGE_COMM_AMT: '10' }];

    const allowed = actionsByKey(buildTcPaymentGridSections({
      trips: [trip({ ownerBrokers })], vendorNames: VENDORS, authorities: ALL_AUTHORITIES,
    }));
    assert.deepEqual(allowed['hire-income-652'], ['Hire Invoice']);
    assert.deepEqual(allowed['add-comm-652'], []);
    assert.deepEqual(allowed['hire-expense-652'], ['Hire Statement']);
    assert.equal(allowed['owner-broker-652-8'], undefined);

    const denied = actionsByKey(buildTcPaymentGridSections({
      trips: [trip()],
      vendorNames: VENDORS,
      authorities: { canHireInvoice: false, canHireStatement: false },
      showHirePaymentAdvice: true,
    }));
    assert.deepEqual(denied['hire-income-652'], ['Payment Advice']);
    assert.deepEqual(denied['hire-expense-652'], []);
  });

  it('returns no sections and no days for a nomination without trips', () => {
    assert.deepEqual(buildTcPaymentGridSections({ trips: [] }), { totalDays: null, sections: [] });
  });
});

describe('getOwnerRelatedName', () => {
  function poolReturning(rows) {
    const calls = [];
    return {
      calls,
      async query(sql, params) {
        calls.push({ sql, params });
        return [rows];
      },
    };
  }

  it('looks the id up by TAX_CODE or LASER_CODE like Legacy getNameOfOwnerRelated', async () => {
    const pool = poolReturning([{ NAME: 'Test Payment' }]);
    assert.equal(await getOwnerRelatedName(pool, 'DE0074'), 'Test Payment');
    assert.match(pool.calls[0].sql, /WHERE TAX_CODE = \? OR LASER_CODE = \?/);
    assert.doesNotMatch(pool.calls[0].sql, /OWNER_RCOSTID = \?/);
    assert.deepEqual(pool.calls[0].params, ['DE0074', 'DE0074']);
  });

  it('echoes the id when no owner related cost matches', async () => {
    assert.equal(await getOwnerRelatedName(poolReturning([]), 'DE9999'), 'DE9999');
  });

  it('skips the lookup for an empty id', async () => {
    const pool = poolReturning([{ NAME: 'War Risk Premium' }]);
    assert.equal(await getOwnerRelatedName(pool, ''), '');
    assert.equal(pool.calls.length, 0);
  });
});

describe('withTcFormLinks', () => {
  const sections = [{
    key: 'ops-costs',
    lines: [{
      key: 'other-expense',
      actions: [
        { key: 'otherInvoice', enabled: true, migrated: false, randomId: '93761', vendorId: 'SO1272', amount: '1200', desc: 'Survey (Owner)', invType: 'Other Expense Invoice' },
        { key: 'paymentAdvice', enabled: false, migrated: false },
        { key: 'clubbed', enabled: true, migrated: false },
      ],
    }],
  }];

  it('links an enabled form action with the Legacy query keys and the page', () => {
    const [first] = withTcFormLinks(sections, { comId: 318, page: '3' })[0].lines[0].actions;
    assert.equal(first.migrated, true);
    assert.equal(
      first.href,
      '/internal-user/vc/ops-tc/other-invoice?comid=318&page=3&randomid=93761&vendor=SO1272&amount=1200&desc=Survey+%28Owner%29&invtype=Other+Expense+Invoice',
    );
  });

  it('leaves disabled actions and actions without a TC form unlinked', () => {
    const [, disabled, unknown] = withTcFormLinks(sections, { comId: 318 })[0].lines[0].actions;
    assert.equal(disabled.href, undefined);
    assert.equal(disabled.migrated, false);
    assert.equal(unknown.href, undefined);
  });
});

describe('paid summary SQL', () => {
  it('reads the total and the first row date without mixing an aggregate and a bare column', () => {
    const sql = paymentSummarySql('invoice_tchire_master', 'INVOICEID', 'COMID = ?');
    assert.match(sql, /\(SELECT SUM\(P_AMT\) FROM invoice_tchire_master WHERE COMID = \?\) AS P_AMT/);
    assert.match(sql, /\(SELECT P_DATE FROM invoice_tchire_master WHERE COMID = \? ORDER BY INVOICEID ASC LIMIT 1\) AS P_DATE/);
    assert.doesNotMatch(sql, /SUM\(P_AMT\) AS P_AMT, P_DATE/);
  });

  it('shows what an Other Income line received', () => {
    const { sections } = buildTcPaymentGridSections({
      trips: [{
        s1: { TC_SLAVE1ID: 1, RANDOMID: '93761' },
        ownerBrokers: [],
        otherIncome: [{
          DESCRIPTION: 'Ballast bonus',
          OTHER_AMT: '5000.00',
          OTHER_EXP_VENDOR: 'CH1058',
          paid: { totalPaid: '300', lastPaidDate: '03-12-2026' },
        }],
        otherExpense: [],
      }],
      vendorNames: new Map([['CH1058', 'ARROWCOM']]),
    });
    const line = sections.find((s) => s.key === 'other-income').lines[0];
    assert.equal(line.totalPaid, '300');
    assert.equal(line.lastPaidDate, '03-12-2026');
  });
});

describe('Other Expense total paid (TCO-11)', () => {
  it('prints 0 when both payment totals are NULL', () => {
    assert.equal(otherExpenseTotalPaid('', ''), '0');
  });

  it('adds payment advice and request payments', () => {
    assert.equal(otherExpenseTotalPaid('1500', '250.5'), '1750.5');
  });
});
