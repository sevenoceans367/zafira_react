import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  expensePartyTotals,
  patchForExpenseDescription,
  recapExpenseRowFromDetail,
  recapExpensesForSave,
  validExpenseTypeId,
} from './tcRecapExpenses.js';

const EXPENSE_TYPES = [
  { id: '1', name: 'Charterer' },
  { id: '2', name: 'Shipowner' },
  { id: '3', name: 'Technical' },
];

describe('TC Recap expense rows: loader', () => {
  it('maps a saved slave2 row to Expense Desc., Account, Add to Total, Amount and Vendor', () => {
    assert.deepEqual(
      recapExpenseRowFromDetail({ expenseTypeId: '2', description: 'DE0057', addToTotal: true, amount: '1500.00', vendor: 'V001' }),
      { expenseTypeId: '2', description: 'DE0057', addToTotal: true, amount: '1500.00', vendor: 'V001' },
    );
  });

  it('shows Account empty for an old row whose EXPENSETYPEID held an owner-cost code (saved as 0) and keeps DESCRIPTION', () => {
    const row = recapExpenseRowFromDetail({ expenseTypeId: '0', description: 'Port dues paid by owner', addToTotal: false, amount: '75', vendor: '' });
    assert.equal(row.expenseTypeId, '');
    assert.equal(row.description, 'Port dues paid by owner');
  });

  it('treats an EXPENSETYPEID that is not an expense type as empty once the lookups are loaded', () => {
    assert.equal(validExpenseTypeId('41', EXPENSE_TYPES), '');
    assert.equal(validExpenseTypeId('3', EXPENSE_TYPES), '3');
    assert.equal(validExpenseTypeId('41', []), '41', 'kept until the lookups load, so a save cannot blank it');
  });
});

describe('TC Recap expense rows: save payload', () => {
  it('sends only the slave2 fields; Account is dropped when it is not an expense type', () => {
    const payload = recapExpensesForSave([
      { expenseTypeId: '1', description: 'DE0057', addToTotal: true, amount: '1500', vendor: 'V001', notes: 'Owner', vendorId: 'X' },
      { expenseTypeId: '41', description: 'free text', addToTotal: false, amount: '75', vendor: '' },
    ], EXPENSE_TYPES);
    assert.deepEqual(payload, [
      { expenseTypeId: '1', description: 'DE0057', addToTotal: true, amount: '1500', vendor: 'V001' },
      { expenseTypeId: '', description: 'free text', addToTotal: false, amount: '75', vendor: '' },
    ]);
  });

  it('picking an Expense Desc. ticks Add to Total and never clears it (Legacy markCheckBox)', () => {
    assert.deepEqual(patchForExpenseDescription({ addToTotal: false }, 'DE0009'), { description: 'DE0009', addToTotal: true });
    assert.deepEqual(patchForExpenseDescription({ addToTotal: true }, ''), { description: '', addToTotal: true });
    assert.deepEqual(patchForExpenseDescription({ addToTotal: false }, ''), { description: '', addToTotal: false });
  });
});

describe('TC Recap Ref Charterers / Ref Owners / Total Expenses', () => {
  it('counts TC Expense rows by Account (1 Charterer, 2 Shipowner, 3 Technical in neither) plus Pre-TC rows by type', () => {
    const totals = expensePartyTotals(
      [
        { expenseType: 'Owner', amount: '400' },
        { expenseType: 'Charterer', amount: '300' },
      ],
      [
        { expenseTypeId: '1', amount: '1500', addToTotal: true },
        { expenseTypeId: '2', amount: '2500', addToTotal: true },
        { expenseTypeId: '3', amount: '800', addToTotal: false },
        { expenseTypeId: '0', amount: '75', addToTotal: true },
      ],
    );
    assert.deepEqual(totals, {
      refCharterers: 300 + 1500,
      refOwners: 400 + 2500,
      tcAddToTotal: 1500 + 2500 + 75,
      preTcTotal: 700,
    });
  });
});
