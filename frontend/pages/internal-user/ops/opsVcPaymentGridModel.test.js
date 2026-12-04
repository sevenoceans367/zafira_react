import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { groupPaymentGridSections, restyleActionLabel } from './opsVcPaymentGridModel.js';

function row(key, name, amount, extra = {}) {
  return { key, name, amount, netAmount: amount, vendorName: '', totalPaid: '', actions: [], badges: [], ...extra };
}

const invoice = { key: 'otherInvoice', label: 'Invoice', enabled: true, migrated: false };
const paymentAdvice = { key: 'paymentAdvice', label: 'Payment Advice', enabled: true, migrated: false };

/** FUGA (COMID 318) as GET /ops-tc/payment-grid returns it. */
const FUGA_SECTIONS = [
  { key: 'hire-income', lines: [row('hire-income-652', 'Hire Income', '3168370.69')] },
  {
    key: 'commissions',
    lines: [
      row('add-comm-652', 'Address Commission', '117564.26'),
      row('broker-comm-652', 'Charterers side Broker Comm', '0.00'),
    ],
  },
  {
    key: 'ops-costs',
    lines: [
      row('other-expense-652-0', 'Other Expense', '100.00'),
      row('other-expense-652-1', 'Other Expense', '100.00'),
      row('other-expense-652-2', 'Other Expense', '1170.98'),
      row('other-expense-652-3', 'Other Expense', '7818.84'),
    ],
  },
  { key: 'hireage', lines: [row('hire-expense-652', 'Hire', '4300483.39')] },
];

const round2 = (value) => Math.round(value * 100) / 100;

describe('groupPaymentGridSections', () => {
  it('reconciles FUGA to the TC worksheet voyage result and TCE', () => {
    const { kpis } = groupPaymentGridSections(FUGA_SECTIONS, { totalDays: 232.2257, grouping: 'tc' });
    assert.deepEqual(
      [kpis.incomeTotal, kpis.expenseTotal, kpis.net, kpis.tce].map(round2),
      [3168370.69, 4427237.47, -1258866.78, -5420.88],
    );
  });

  it('lists hire first, then commissions and ops costs in Legacy order', () => {
    const model = groupPaymentGridSections(FUGA_SECTIONS, { grouping: 'tc' });
    assert.deepEqual(model.income.lines.map((r) => r.name), ['Hire Income']);
    assert.deepEqual(model.expenses.table.lines.map((r) => r.key), [
      'hire-expense-652',
      'add-comm-652',
      'broker-comm-652',
      'other-expense-652-0',
      'other-expense-652-1',
      'other-expense-652-2',
      'other-expense-652-3',
    ]);
  });

  it('keeps Owners side brokerage as a hire expense with its amount', () => {
    const sections = [{
      key: 'hireage',
      lines: [
        row('owner-broker-652-7', 'Owners side Brokerage commission', '55562.22'),
        row('hire-expense-652', 'Hire', '4300483.39'),
      ],
    }];
    const model = groupPaymentGridSections(sections, { grouping: 'tc' });
    assert.deepEqual(
      model.expenses.table.lines.map((r) => [r.name, r.lineKind, r.amountValue]),
      [
        ['Owners side Brokerage commission', 'hire', 55562.22],
        ['Hire', 'hire', 4300483.39],
      ],
    );
    assert.equal(round2(model.kpis.expenseTotal), 4356045.61);
  });

  it('adds only a Hire Income placeholder when the grid has no hire income', () => {
    const tc = groupPaymentGridSections([], { grouping: 'tc' });
    assert.deepEqual(tc.income.lines.map((r) => [r.name, Boolean(r.isPlaceholder)]), [['Hire Income', true]]);

    const spot = groupPaymentGridSections([]);
    assert.deepEqual(spot.income.lines.map((r) => r.name), ['Freight', 'Demurrage']);
  });

  it('drops Owners side brokerage on Spot', () => {
    const sections = [{
      key: 'hireage',
      lines: [row('owners-broker', 'Owners Side Brokerage', '10'), row('hire', 'Hire', '20')],
    }];
    assert.deepEqual(groupPaymentGridSections(sections).expenses.table.lines.map((r) => r.name), ['Hire']);
  });
});

describe('restyleActionLabel', () => {
  it('keeps TC invoice, payment and statement buttons apart', () => {
    const labels = (actions, kind) => actions.map((a) => restyleActionLabel(a.label, kind, 'tc'));
    assert.deepEqual(labels([invoice, paymentAdvice], 'hire'), ['Invoice', 'Payment']);
    assert.deepEqual(labels([invoice, paymentAdvice], 'expense'), ['Invoice', 'Payment']);
    assert.deepEqual(labels([{ label: 'Hire Invoice' }, { label: "Broker's Comm Invoice" }], 'income'), ['Invoice', 'Invoice']);
    assert.deepEqual(labels([{ label: 'Hire Statement' }], 'hire'), ['Statement']);
  });

  it('leaves Spot labels on the Create / Statement scheme', () => {
    assert.equal(restyleActionLabel('Payment Advice', 'expense'), 'Create');
    assert.equal(restyleActionLabel('Payment Advice', 'hire'), 'Statement');
    assert.equal(restyleActionLabel('Final Invoice', 'income'), 'Final · Create');
  });
});
