/**
 * TC Business Sensitivity Analysis (SOPF v5.0 "TC > Sensitivity Analysis", 07 12 2026): the fields the comparison
 * shows for each selected TC estimate, and how an edit made there lands on the estimate's TC Recap form.
 *
 * Every value comes from, and is saved through, the TC Recap model (tcRecapModel.js): the modal keeps each
 * estimate's loaded TC Recap form plus the user's edits, recomputes with computeTcRecapResults, and saves with
 * saveTcRecapEdit, the same two requests the TC Recap Save sends.
 */
import { buildTcInRecapDraft, finalizeTcInRecapDraft, patchTcInDraftHire, patchTcInDraftTerms } from './tcInRecapCalcs.js';
import { computeTcRecapResults, resolveHirePeriod } from './tcRecapModel.js';

/** Revenue (TC Out) inputs: the 10 the mockup lists as "display from inside and editable here". */
export const TC_OUT_FIELDS = [
  { key: 'delDate', label: 'Del Date', kind: 'datetime', hire: true },
  { key: 'reDelDate', label: 'Redel Date', kind: 'datetime', hire: true },
  { key: 'delRangePort', label: 'Del Range', kind: 'text' },
  { key: 'reDelRange', label: 'Redel Range', kind: 'text' },
  { key: 'hireRate', label: 'Hire/Day', kind: 'number', hire: true },
  { key: 'ballastBonus', label: 'BB', kind: 'number' },
  { key: 'cveMonth', label: 'CVE/Month ($)', kind: 'number' },
  { key: 'ilohcUsd', label: 'ILOHC', kind: 'number' },
  { key: 'addComm', label: 'AD Comm (%)', kind: 'number' },
  { key: 'brokerComm', label: 'Brokerage (%)', kind: 'number' },
];

/** Hire In Expense (TC In Hire Recap, Period 1) inputs: the mockup's 8. */
export const TC_IN_FIELDS = [
  { key: 'delDate', label: 'Del Date', kind: 'datetime', hire: true },
  { key: 'reDelDate', label: 'Redel Date', kind: 'datetime', hire: true },
  { key: 'hireRate', label: 'Hire/Day', kind: 'number', hire: true },
  { key: 'ballastBonus', label: 'BB', kind: 'number' },
  { key: 'cveMonth', label: 'CVE/Month ($)', kind: 'number' },
  { key: 'ilohcUsd', label: 'ILOHC', kind: 'number' },
  { key: 'addComm', label: 'AD Comm (%)', kind: 'number' },
  { key: 'brokerComm', label: 'Brokerage (%)', kind: 'number' },
];

const TC_OUT_HIRE_KEYS = new Set(TC_OUT_FIELDS.filter((f) => f.hire).map((f) => f.key));
const TC_IN_HIRE_KEYS = new Set(TC_IN_FIELDS.filter((f) => f.hire).map((f) => f.key));

/**
 * How a number pill reads when it is not being edited: 2 decimals, and 0.00 when empty, so "10000", "10000.00"
 * and an empty field all look alike. Display only: the saved value is not changed. Non-numbers show as typed.
 */
export function formatNumberField(value) {
  const raw = value == null ? '' : String(value).trim();
  if (raw === '') return '0.00';
  const n = Number(raw.replace(/,/g, ''));
  return Number.isFinite(n) ? n.toFixed(2) : raw;
}

/** Edits are absolute values keyed `out.<key>` / `in.<key>`, so re-applying them to a freshly loaded form is safe. */
export function editKey(side, key) {
  return `${side}.${key}`;
}

function splitEdits(edits = {}) {
  const out = {};
  const tcIn = {};
  for (const [name, value] of Object.entries(edits)) {
    const [side, key] = name.split('.');
    if (side === 'out') out[key] = value;
    else if (side === 'in') tcIn[key] = value;
  }
  return { out, tcIn };
}

function hasKeys(obj) {
  return Object.keys(obj).length > 0;
}

/** Trip Schedule dates and Hire/Day are editable here only while Period 1 has one row and no extensions. */
export function tcOutHireEditable(form) {
  return (form?.hirePeriods || []).length <= 1 && !(form?.tcPeriodExtensions || []).length;
}

function tcInDraft(form) {
  return buildTcInRecapDraft(form, form.tcInExpenses || null);
}

/** Hire Recap Trip Schedule is editable here only while Period 1 has one leg and no extension periods. */
export function tcInHireEditable(draft) {
  return (draft?.periods || []).length <= 1 && (draft?.periods?.[0]?.hires || draft?.hires || []).length <= 1;
}

/**
 * The TC Recap form with the sensitivity edits applied, as if typed into the TC Recap and its Hire Recap popup:
 * Trip Schedule row 1 re-priced and copied to the fixture fields (patchHirePeriod), terms set on the form, and
 * Hire In edits made through the popup's own patch + Apply.
 */
export function applySensitivityEdits(form, edits = {}) {
  if (!form) return form;
  const { out, tcIn } = splitEdits(edits);
  let next = form;

  const termEdits = Object.fromEntries(Object.entries(out).filter(([key]) => !TC_OUT_HIRE_KEYS.has(key)));
  if (hasKeys(termEdits)) next = { ...next, ...termEdits };

  const hireEdits = Object.fromEntries(Object.entries(out).filter(([key]) => TC_OUT_HIRE_KEYS.has(key)));
  if (hasKeys(hireEdits) && tcOutHireEditable(next)) {
    const rows = next.hirePeriods?.length ? next.hirePeriods : [{}];
    const hirePeriods = rows
      .map((row, index) => (index === 0 ? { ...row, ...hireEdits } : row))
      .map((row) => resolveHirePeriod(row, next.exchangeRate));
    const first = resolveHirePeriod(hirePeriods[0] || {});
    next = {
      ...next,
      hirePeriods,
      delDate: first.delDate || '',
      reDelDate: first.reDelDate || '',
      durFixPer: first.days || '',
      hireFixPer: first.hireRate || '',
    };
  }

  if (hasKeys(tcIn) && next.contractType === 'tcinout') {
    let draft = tcInDraft(next);
    for (const [key, value] of Object.entries(tcIn)) {
      if (!TC_IN_HIRE_KEYS.has(key)) draft = patchTcInDraftTerms(draft, key, value);
    }
    const tcInHire = Object.fromEntries(Object.entries(tcIn).filter(([key]) => TC_IN_HIRE_KEYS.has(key)));
    if (hasKeys(tcInHire) && tcInHireEditable(draft)) {
      draft = patchTcInDraftHire(draft, 0, tcInHire);
    }
    next = { ...next, tcInExpenses: finalizeTcInRecapDraft(draft) };
  }
  return next;
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** One comparison column: the fields as the modal shows them, and the TC Recap results they produce. */
export function sensitivityColumnView(form) {
  const recap = computeTcRecapResults(form);
  const { tcResults, hirePeriodTotals, expensePartyTotals } = recap;
  const rows = hirePeriodTotals.rows.length ? hirePeriodTotals.rows : [{}];
  const first = rows[0] || {};
  const last = rows[rows.length - 1] || {};
  const isTcInOut = form.contractType === 'tcinout';

  const revenue = {
    delDate: first.delDate || '',
    reDelDate: last.reDelDate || '',
    delRangePort: form.delRangePort ?? '',
    reDelRange: form.reDelRange ?? '',
    days: hirePeriodTotals.totalDays || 0,
    hireRate: first.hireRate ?? '',
    ballastBonus: form.ballastBonus ?? '',
    cveMonth: form.cveMonth ?? '',
    ilohcUsd: form.ilohcUsd ?? '',
    addComm: form.addComm ?? '',
    brokerComm: form.brokerComm ?? '',
    netHire: num(tcResults.netHire),
    netHirePerDay: num(tcResults.netHirePerDay),
  };

  let hireIn = null;
  if (isTcInOut) {
    const draft = tcInDraft(form);
    const terms = draft.terms || draft.periods?.[0]?.terms || {};
    const legs = draft.periods?.[0]?.hires || draft.hires || [];
    const leg = legs[0] || {};
    const lastLeg = legs[legs.length - 1] || {};
    hireIn = {
      delDate: leg.deliveryDate || '',
      reDelDate: lastLeg.redeliveryDate || '',
      hireRate: leg.dailyHire ?? '',
      ballastBonus: terms.ballastBonus ?? '',
      cveMonth: terms.cveMonth ?? '',
      ilohcUsd: terms.ilohcUsd ?? terms.ilohc ?? '',
      addComm: terms.addComm ?? '',
      brokerComm: terms.brokerComm ?? '',
      netHireExp: num(tcResults.netHireInExpense),
      hireEditable: tcInHireEditable(draft),
    };
  }

  return {
    isTcInOut,
    tcOutHireEditable: tcOutHireEditable(form),
    revenue,
    tcOutExp: num(expensePartyTotals.tcAddToTotal),
    hireIn,
    tcEarnings: num(tcResults.profit),
    dailyPnl: num(tcResults.profitPerDay),
    recap,
  };
}
