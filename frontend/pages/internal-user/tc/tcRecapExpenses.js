/**
 * Edit TC Recap > TC Expenses rows, bound like Bainbridge Legacy
 * (internal-user/sopf/updatetcestimatecal.php:663-723, saved by
 * functions_internal_user_dryout.inc.php updateTCEstimateCal:24383; Vendor as the Ops
 * worksheet saves it, :25306):
 *   Expense Desc. (selExpOwnerRelated, owner_related_cost_master LASER_CODE) -> DESCRIPTION
 *     (a cost without a code saves its NAME; Legacy posts '' there and loses the pick)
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
  // EXPENSETYPEID exactly as loaded (screen only): an old row's 0 shows as no Account but saves as 0.
  expenseTypeIdAsSaved: '',
  description: '',
  // The cost picked this session (screen only, not saved): several costs can share one code.
  descriptionCostId: '',
  addToTotal: false,
  amount: '',
  vendor: '',
};

/** Legacy #selOwRel first option (getOwnerRelatedCostListForTallyInvoice, dryout.inc.php:23165). */
export const SELECT_FROM_LIST = '---Select from list---';

function str(value) {
  return value == null ? '' : String(value).trim();
}

/**
 * The saved EXPENSETYPEID, or '' for none. The old v5 binding saved an owner-related cost code here
 * (stored as 0 in the int column), so 0 reads as no Account. Any other id is kept as saved, even one
 * that is not an active expense type, so an untouched save never erases it.
 */
export function savedExpenseTypeId(value) {
  const id = str(value);
  return !id || id === '0' ? '' : id;
}

/** Account options: the active expense types, plus the row's saved id when it is not one of them. */
export function accountOptions(expenseTypes, value) {
  const types = expenseTypes || [];
  const id = savedExpenseTypeId(value);
  if (!id || types.some((type) => str(type.id) === id)) return types;
  return [...types, { id, name: `Unknown type (${id})` }];
}

/**
 * When the CP Charterer changes, only a row nobody has filled in (the default blank row) takes it as
 * its Vendor, like a row added with +. A row with data keeps its Vendor, even a blank one.
 */
export function seedVendorOnCharterer(row, charterer) {
  const untouched = !str(row?.vendor) && !str(row?.description) && !str(row?.amount)
    && !str(row?.expenseTypeId) && !str(row?.expenseTypeIdAsSaved);
  return untouched ? { ...row, vendor: charterer || '' } : row;
}

/** A loaded slave2 STATUS=2 row as a recap form row. DESCRIPTION is kept as saved. */
export function recapExpenseRowFromDetail(row = {}) {
  return {
    ...EMPTY_TC_EXPENSE,
    expenseTypeId: savedExpenseTypeId(row.expenseTypeId),
    expenseTypeIdAsSaved: str(row.expenseTypeId),
    description: row.description == null ? '' : String(row.description),
    addToTotal: row.addToTotal === true || row.addToTotal === 1 || row.addToTotal === '1',
    amount: row.amount == null ? '' : String(row.amount),
    vendor: str(row.vendor),
  };
}

const costOptionId = (cost) => `cost:${cost.costId}`;

/**
 * What DESCRIPTION stores for a cost: its code (LASER_CODE), or its NAME when it has no code.
 * Legacy posts an empty value for a code-less cost, so the pick is lost; that bug is not ported.
 */
export function costSavedValue(cost) {
  return str(cost?.code) || str(cost?.name);
}

/**
 * Expense Desc. options as Legacy builds them (dryout.inc.php:23161): "---Select from list---", then every
 * active owner-related cost by NAME. Options are keyed by cost id; the saved value is costSavedValue().
 */
export function expenseDescOptions(costList) {
  return [
    { id: '', name: SELECT_FROM_LIST },
    ...(costList || []).map((cost) => ({ id: costOptionId(cost), name: cost.name })),
  ];
}

/** The cost Legacy shows for a saved code: jQuery 1.8.3 .val() keeps the last option with that value. */
export function costForCode(code, costList) {
  const wanted = str(code);
  if (!wanted) return null;
  let found = null;
  for (const cost of costList || []) {
    if (str(cost.code) === wanted) found = cost;
  }
  return found;
}

/**
 * The cost a saved DESCRIPTION re-selects: a code matches the last cost with that code (Legacy); a name
 * matches a code-less cost with that name (saved by costSavedValue).
 */
function costForDescription(description, costList) {
  const byCode = costForCode(description, costList);
  if (byCode) return byCode;
  const wanted = str(description);
  if (!wanted) return null;
  let found = null;
  for (const cost of costList || []) {
    if (!str(cost.code) && str(cost.name) === wanted) found = cost;
  }
  return found;
}

/** Display text for a saved DESCRIPTION: the cost name for a code, else the saved text as it is. */
export function ownerCostName(description, costList) {
  const cost = costForCode(description, costList);
  return cost ? cost.name : (description == null ? '' : String(description));
}

/**
 * Which option shows for a row. A saved description that is no cost code (old rows stored a name)
 * gets an extra option carrying the saved text.
 */
export function expenseDescSelection(row, costList) {
  const description = str(row?.description);
  const picked = (costList || []).find((cost) => str(cost.costId) === str(row?.descriptionCostId));
  if (picked && costSavedValue(picked) === description) return { value: costOptionId(picked), extra: null };
  if (!description) return { value: '', extra: null };
  const cost = costForDescription(description, costList);
  if (cost) return { value: costOptionId(cost), extra: null };
  const id = `text:${description}`;
  return { value: id, extra: { id, name: description } };
}

/**
 * Picking an option saves the cost's code (or its name when it has none). Like Legacy markCheckBox (updatetcestimatecal.php:2627),
 * any change ticks Add to TTL and never clears it; picking the option already shown changes nothing.
 */
export function patchForExpenseDescription(row, optionId, costList) {
  const id = str(optionId);
  if (id === expenseDescSelection(row, costList).value) return {};
  if (!id) return { description: '', descriptionCostId: '', addToTotal: true };
  const cost = (costList || []).find((c) => costOptionId(c) === id);
  if (!cost) return {};
  return { description: costSavedValue(cost), descriptionCostId: str(cost.costId), addToTotal: true };
}

/**
 * Rows as the calc save writes them (tcEstimateDb.js replaceCalcChildren). A row loaded with
 * EXPENSETYPEID 0 and no Account picked since saves 0 again, not NULL.
 */
export function recapExpensesForSave(rows) {
  return (rows || []).map((row) => ({
    expenseTypeId: savedExpenseTypeId(row.expenseTypeId)
      || (str(row.expenseTypeIdAsSaved ?? row.expenseTypeId) === '0' ? '0' : ''),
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
    const typeId = savedExpenseTypeId(row.expenseTypeId);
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
