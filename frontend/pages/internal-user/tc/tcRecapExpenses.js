/**
 * Edit TC Recap > TC Expenses rows, bound like Bainbridge Legacy
 * (internal-user/sopf/updatetcestimatecal.php:663-723, saved by
 * functions_internal_user_dryout.inc.php updateTCEstimateCal:24383; Vendor as the Ops
 * worksheet saves it, :25306):
 *   Expense Desc. (selExpOwnerRelated, owner_related_cost_master LASER_CODE) -> DESCRIPTION
 *   Account (selExpenseType, expense_type_master)                         -> EXPENSETYPEID
 *   Add to Total (ChkAddToTTL)                                            -> CHK_ADDTTL
 *   Expense Amt (txtOtherExpense)                                         -> OTHER_AMT
 *   Vendor (selOthExpVendor)                                              -> OTHER_EXP_VENDOR
 */

/** expense_type_master ids: 1 Charterer, 2 Shipowner, 3 Technical. */
export const EXPENSE_TYPE_CHARTERER = '1';
export const EXPENSE_TYPE_SHIPOWNER = '2';

export const EMPTY_TC_EXPENSE = {
  expenseTypeId: '',
  description: '',
  addToTotal: false,
  amount: '',
  vendor: '',
};

function str(value) {
  return value == null ? '' : String(value).trim();
}

/**
 * The saved EXPENSETYPEID when it is a real expense type, else ''. The old v5 binding saved an
 * owner-related cost code here (stored as 0 in the int column), so those rows show Account empty.
 * Before the lookups load, any non-zero id is kept so a save cannot blank it.
 */
export function validExpenseTypeId(value, expenseTypes) {
  const id = str(value);
  if (!id || id === '0') return '';
  if (!Array.isArray(expenseTypes) || expenseTypes.length === 0) return id;
  return expenseTypes.some((type) => str(type.id) === id) ? id : '';
}

/** A loaded slave2 STATUS=2 row as a recap form row. DESCRIPTION is kept as saved. */
export function recapExpenseRowFromDetail(row = {}) {
  return {
    ...EMPTY_TC_EXPENSE,
    expenseTypeId: validExpenseTypeId(row.expenseTypeId),
    description: row.description == null ? '' : String(row.description),
    addToTotal: row.addToTotal === true || row.addToTotal === 1 || row.addToTotal === '1',
    amount: row.amount == null ? '' : String(row.amount),
    vendor: str(row.vendor),
  };
}

/** Legacy markCheckBox (updatetcestimatecal.php:2627): picking a description ticks Add to TTL, never clears it. */
export function patchForExpenseDescription(row, code) {
  const description = code == null ? '' : String(code);
  return description
    ? { description, addToTotal: true }
    : { description, addToTotal: row?.addToTotal === true };
}

/** Rows as the calc save writes them (tcEstimateDb.js replaceCalcChildren). */
export function recapExpensesForSave(rows, expenseTypes) {
  return (rows || []).map((row) => ({
    expenseTypeId: validExpenseTypeId(row.expenseTypeId, expenseTypes),
    description: row.description == null ? '' : String(row.description),
    addToTotal: row.addToTotal === true,
    amount: row.amount == null ? '' : String(row.amount),
    vendor: str(row.vendor),
  }));
}

/**
 * Right panel Ref Charterers / Ref Owners and the TC Expenses Total.
 * Pre-TC rows count by their saved Owner / Charterer type; TC Expense rows by EXPENSETYPEID
 * (1 Charterer, 2 Shipowner; 3 Technical counts in neither). Total = Add-to-Total rows only.
 */
export function expensePartyTotals(itineraryExpenses, otherExpenses) {
  const amount = (row) => Number(row?.amount) || 0;
  let preTcOwners = 0;
  let preTcCharterers = 0;
  for (const row of itineraryExpenses || []) {
    const type = str(row.expenseType).toLowerCase();
    if (type === 'owner') preTcOwners += amount(row);
    else if (type === 'charterer') preTcCharterers += amount(row);
  }
  let tcOwners = 0;
  let tcCharterers = 0;
  let tcAddToTotal = 0;
  for (const row of otherExpenses || []) {
    const typeId = validExpenseTypeId(row.expenseTypeId);
    if (typeId === EXPENSE_TYPE_SHIPOWNER) tcOwners += amount(row);
    else if (typeId === EXPENSE_TYPE_CHARTERER) tcCharterers += amount(row);
    if (row.addToTotal === true) tcAddToTotal += amount(row);
  }
  return {
    refOwners: preTcOwners + tcOwners,
    refCharterers: preTcCharterers + tcCharterers,
    tcAddToTotal,
    preTcTotal: preTcOwners + preTcCharterers,
  };
}
