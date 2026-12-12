import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SELECT_FROM_LIST,
  expenseDescOptions,
  expenseDescSelection,
  expensePartyTotals,
  ownerCostName,
  patchForExpenseDescription,
  recapExpenseRowFromDetail,
  accountOptions,
  recapExpensesForSave,
  savedExpenseTypeId,
  seedVendorOnCharterer,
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
      { expenseTypeId: '2', expenseTypeIdAsSaved: '2', description: 'DE0057', descriptionCostId: '', addToTotal: true, amount: '1500.00', vendor: 'V001' },
    );
  });

  it('shows Account empty for an old row whose EXPENSETYPEID held an owner-cost code (saved as 0) and keeps DESCRIPTION', () => {
    const row = recapExpenseRowFromDetail({ expenseTypeId: '0', description: 'Port dues paid by owner', addToTotal: false, amount: '75', vendor: '' });
    assert.equal(row.expenseTypeId, '');
    assert.equal(row.description, 'Port dues paid by owner');
  });

  it('keeps an EXPENSETYPEID that is not an active expense type and offers it as "Unknown type (id)"', () => {
    assert.equal(savedExpenseTypeId('23'), '23');
    assert.deepEqual(accountOptions(EXPENSE_TYPES, '23').map((o) => o.name), ['Charterer', 'Shipowner', 'Technical', 'Unknown type (23)']);
    assert.deepEqual(accountOptions(EXPENSE_TYPES, '3'), EXPENSE_TYPES);
    assert.deepEqual(accountOptions(EXPENSE_TYPES, ''), EXPENSE_TYPES);
  });
});

describe('TC Recap expense rows: save payload', () => {
  it('sends only the slave2 fields; an untouched unknown Account or an untouched 0 is saved unchanged', () => {
    const payload = recapExpensesForSave([
      { expenseTypeId: '1', description: 'DE0057', addToTotal: true, amount: '1500', vendor: 'V001', notes: 'Owner', vendorId: 'X', descriptionCostId: '12' },
      { expenseTypeId: '23', description: 'free text', addToTotal: false, amount: '75', vendor: '' },
      recapExpenseRowFromDetail({ expenseTypeId: '0', description: 'old row', addToTotal: false, amount: '10', vendor: '' }),
      { ...recapExpenseRowFromDetail({ expenseTypeId: '0', description: 'old row 2', amount: '5' }), expenseTypeId: '3' },
      { expenseTypeId: '', description: 'new row', addToTotal: false, amount: '1', vendor: '' },
    ]);
    assert.deepEqual(payload, [
      { expenseTypeId: '1', description: 'DE0057', addToTotal: true, amount: '1500', vendor: 'V001' },
      { expenseTypeId: '23', description: 'free text', addToTotal: false, amount: '75', vendor: '' },
      { expenseTypeId: '0', description: 'old row', addToTotal: false, amount: '10', vendor: '' },
      { expenseTypeId: '3', description: 'old row 2', addToTotal: false, amount: '5', vendor: '' },
      { expenseTypeId: '', description: 'new row', addToTotal: false, amount: '1', vendor: '' },
    ]);
  });
});

// owner_related_cost_master STATUS=1 by NAME, as the lookups return it (clone 13377 has the same shapes).
const COSTS = [
  { costId: '11', code: 'DE0009', name: 'Bunker Duty' },
  { costId: '12', code: 'DE0057', name: 'Canal Dues' },
  { costId: '13', code: '', name: 'EU ETS' },
  { costId: '14', code: 'DE0009', name: 'Final Bunker Duty' },
  { costId: '15', code: '', name: 'Turkish Straits Levy' },
];

describe('TC Recap Expense Desc. options (Legacy #selOwRel)', () => {
  it('lists "---Select from list---" first, then every cost incl. those without a code, keyed by cost id', () => {
    const options = expenseDescOptions(COSTS);
    assert.deepEqual(options.map((o) => o.name), [SELECT_FROM_LIST, 'Bunker Duty', 'Canal Dues', 'EU ETS', 'Final Bunker Duty', 'Turkish Straits Levy']);
    assert.equal(new Set(options.map((o) => o.id)).size, options.length, 'option ids are unique even when costs share a code');
  });

  it('picking a cost saves its code and ticks Add to Total; a cost without a code saves its name', () => {
    const empty = { description: '', descriptionCostId: '', addToTotal: false };
    assert.deepEqual(patchForExpenseDescription(empty, 'cost:11', COSTS), { description: 'DE0009', descriptionCostId: '11', addToTotal: true });
    assert.deepEqual(patchForExpenseDescription(empty, 'cost:13', COSTS), { description: 'EU ETS', descriptionCostId: '13', addToTotal: true });
  });

  it('a saved code-less cost name re-selects that cost after reload and shows its name', () => {
    assert.deepEqual(expenseDescSelection({ description: 'EU ETS', descriptionCostId: '' }, COSTS), { value: 'cost:13', extra: null });
    assert.equal(ownerCostName('EU ETS', COSTS), 'EU ETS');
  });

  it('any change ticks Add to Total, nothing clears it, re-picking the shown option changes nothing (markCheckBox)', () => {
    const picked = { description: 'DE0057', descriptionCostId: '12', addToTotal: false };
    assert.deepEqual(patchForExpenseDescription(picked, '', COSTS), { description: '', descriptionCostId: '', addToTotal: true });
    assert.deepEqual(patchForExpenseDescription(picked, 'cost:12', COSTS), {});
  });

  it('keeps the picked cost on screen when two costs share a code', () => {
    const row = { description: 'DE0009', descriptionCostId: '11' };
    assert.deepEqual(expenseDescSelection(row, COSTS), { value: 'cost:11', extra: null });
  });

  it('a loaded code shows the last cost with that code, as Legacy jQuery 1.8.3 .val() does', () => {
    assert.deepEqual(expenseDescSelection({ description: 'DE0009' }, COSTS), { value: 'cost:14', extra: null });
    assert.equal(ownerCostName('DE0009', COSTS), 'Final Bunker Duty');
    assert.equal(ownerCostName('DE0057', COSTS), 'Canal Dues');
  });

  it('an old row that saved a name shows it as it is', () => {
    assert.deepEqual(expenseDescSelection({ description: 'Canal Dues' }, COSTS), {
      value: 'text:Canal Dues',
      extra: { id: 'text:Canal Dues', name: 'Canal Dues' },
    });
    assert.equal(ownerCostName('Canal Dues', COSTS), 'Canal Dues');
    assert.equal(ownerCostName('', COSTS), '');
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

describe('TC Recap Ref totals with an unknown Account', () => {
  it('a row with an unknown EXPENSETYPEID counts in neither Ref Charterers nor Ref Owners', () => {
    const totals = expensePartyTotals([], [{ expenseTypeId: '23', amount: '60', addToTotal: true }]);
    assert.deepEqual(totals, { refCharterers: 0, refOwners: 0, tcAddToTotal: 60, preTcTotal: 0 });
  });
});

describe('TC Recap vendor when the CP Charterer changes', () => {
  it('a row with data keeps a blank Vendor; only the untouched default row takes the CP Charterer', () => {
    const filled = { expenseTypeId: '1', description: 'DE0057', amount: '1500', vendor: '', addToTotal: true };
    assert.equal(seedVendorOnCharterer(filled, 'CH0012'), filled);
    assert.equal(seedVendorOnCharterer({ ...filled, vendor: 'SM0001' }, 'CH0012').vendor, 'SM0001');
    const blank = { expenseTypeId: '', description: '', amount: '', vendor: '', addToTotal: false };
    assert.equal(seedVendorOnCharterer(blank, 'CH0012').vendor, 'CH0012');
    const oldZero = { expenseTypeId: '', expenseTypeIdAsSaved: '0', description: '', amount: '', vendor: '' };
    assert.equal(seedVendorOnCharterer(oldZero, 'CH0012'), oldZero);
  });
});
