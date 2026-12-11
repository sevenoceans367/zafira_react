import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import {
  AttachmentDropzone,
  Button,
  CardSelect,
  DmyDateInput,
  LoadingOverlay,
  RowAddButton,
  RowDelButton,
  useAlert,
  useConfirm,
} from '@bainbridge/shared-ui';
import { attachmentUrl } from '@bainbridge/shared-routing';
import { getUser } from '@bainbridge/shared-auth';
import { useTcModule } from '../../../hooks/useTcModule.js';
import { periodContractAppPath } from '../../../constants/periodContractModule.js';
import { fetchOpsTcOperators } from '../../../services/opsTc.js';
import { fetchTcBusinessTypes, hasDateValue, hireRateForOffHireEvent, resolveXRate } from '../../../services/tcEstimates.js';
import { fetchTankerParticulars } from '../../../services/vesselTankerParticulars.js';
import { fetchVesselEstimatePrefill } from '../../../services/estimateDetail.js';
import VesselParticularsReadonlyContent from '../fleet/VesselParticularsReadonlyContent.jsx';
import VesselSearchSelect from '../sopf/VesselSearchSelect.jsx';
import CollapsiblePanel from '../sopf/CollapsiblePanel.jsx';
import WorksheetActionFooter from '../WorksheetActionFooter.jsx';
import TcFormHeaderActions from './TcFormHeaderActions.jsx';
import TcInHireRecapModal from './TcInHireRecapModal.jsx';
import TcPeriodBlock from './TcPeriodBlock.jsx';
import { TcInVendorFields } from './TcWorksheetVendorFields.jsx';
import { shouldIncludeTcInInPayload } from './tcInRecapCalcs.js';
import { formatDaysRateAmount, resolveBunkerProductAmount } from './tcPeriodAmounts.js';
import {
  EMPTY_BUNKER,
  EMPTY_HIRE,
  EMPTY_INCOME,
  EMPTY_ITIN_EXP,
  EMPTY_OFF,
  updateRow,
} from './tcCalcForm.js';
import {
  EXT_EMPTY_HIRE,
  EXT_EMPTY_OFF,
  EXT_EMPTY_OFF_BUNKER,
  emptyTcPeriodExtension,
  emptyTcPeriodTerms,
  normalizeLoadedExtensions,
  resolveHirePeriod,
  resolveOffHire,
  summarizeHirePeriodRows,
  summarizeOffHireRows,
} from './tcPeriodExtensions.js';
import { getTcAddRowBlockMessage } from './tcRecapValidation.js';
import { buildTcResultsRows, formatResult, tcResultsPanels } from './tcResultsRows.js';
import {
  DateField,
  Field,
  OWNER_CHARTERER_OPTIONS,
  PeriodConnectSelect,
  SECTION_ICONS,
  TableCardSelect,
  TextInput,
  TsecCard,
  XIcon,
  gradeSelectClass,
  normalizeCharteringTeam,
  ownerChipClass,
  resolveChartererAddress,
  sortBunkersVlsfoFirst,
} from './tcRecapUi.jsx';
import { useTcCalcForm } from './useTcCalcForm.js';
import { knownOperatorId } from '../ops/opsOperator.js';
import { applyVesselPrefill, clearVesselParticulars, VESSEL_PREFILL_KEYS } from './tcVesselPrefill.js';
import styles from './TcPages.module.css';

/** Legacy worksheet TC Expense rows start with Add to TTL unchecked (updatecost_sheet_tc.php). */
const EMPTY_WS_EXPENSE = { expenseTypeId: '', description: '', addToTotal: false, amount: '', vendor: '' };
const EMPTY_OFF_BUNKER = { bunkerId: '', gradeName: '', qty: '', price: '', amount: '' };
const CONTRACT_TYPE_OPTIONS = [
  { id: 'tcout', name: 'TC Out' },
  { id: 'tcinout', name: 'TC In/TC Out' },
];
/**
 * TC Terms the worksheet keeps locked: none. Every term the TC Recap lets the user edit is editable on an open sheet
 * (owner rule, 9 Dec: "whatever the recap allows"), Brokerage Paid By included; a closed sheet locks them all.
 */
const LOCKED_TERMS = [];
/** Add Period (Extension) blocks: the same rule; the terms are saved in the extension JSON. */
const EXT_LOCKED_TERMS = [];
/** TC Terms for Voyage the sheet saves (PR #107 keys), editable on an open sheet as on Spot. */
const VOYAGE_TERMS = [
  ['speedLaden', 'Speed Laden (kts)'], ['speedBallast', 'Speed Ballast (kts)'],
  ['foConsLaden', 'FO Cons Laden (MT/day)'], ['doConsLaden', 'DO Cons Laden (MT/day)'],
  ['foConsBallast', 'FO Cons Ballast (MT/day)'], ['doConsBallast', 'DO Cons Ballast (MT/day)'],
  ['foConsLdg', 'FO Cons Ldg (MT/day)'], ['doConsLdg', 'DO Cons Ldg (MT/day)'],
  ['foConsDisch', 'FO Cons Disch (MT/day)'], ['doConsDisch', 'DO Cons Disch (MT/day)'],
  ['foConsIdle', 'FO Cons Idle (MT/day)'], ['doConsIdle', 'DO Cons Idle (MT/day)'],
  ['loadRate', 'Load Rate (MT/day)'], ['dischRate', 'Disch Rate (MT/day)'],
];

function lookupName(list, id) {
  if (id == null || id === '') return '';
  const found = (list || []).find((opt) => String(opt.id) === String(id));
  return found?.name || String(id);
}

/**
 * Options with a stored value that is no longer listed, so a save never drops it silently. `names` (e.g. every
 * user, active or not) gives that value its name instead of its code.
 */
/**
 * Legacy getVendorListNewUpdate starts every vendor list with "---Select from list---" (value ''), so an optional
 * vendor can be cleared again after one is picked.
 */
const withVendorClear = (options) => [{ id: '', name: 'Select from list' }, ...options];

function withStoredOption(options, value, names = []) {
  const current = value == null ? '' : String(value);
  if (!current || current === '0' || options.some((opt) => String(opt.id) === current)) return options;
  return [...options, { id: current, name: lookupName(names, current) }];
}

/** Recap "Add Bunkers" on an off-hire row: VLSFO and LSMGO rows first (TcFixtureFormPage defaultOffHireBunkers). */
function defaultOffHireBunkers(lookupsBunkers = []) {
  const rows = ['VLSFO', 'LSMGO'].map((name) => {
    const match = (lookupsBunkers || []).find((b) => String(b.name || '').toUpperCase().includes(name));
    return { ...EMPTY_OFF_BUNKER, bunkerId: match ? String(match.id) : '', gradeName: match?.name || name };
  });
  return rows.length ? rows : [{ ...EMPTY_OFF_BUNKER }];
}

/** Worksheet-only fields on top of the shared calculate form (saved by the worksheet header, PR #107). */
export function extendWorksheetForm(form, estimate = {}) {
  return {
    ...form,
    delRangePort: estimate.delRangePort ?? '',
    reDelRange: estimate.reDelRange ?? '',
    charterer: estimate.charterer ?? '',
    charteringTeam: estimate.charteringTeam ?? '',
    charteringPic1: estimate.charteringPic1 ?? '',
    periodId: estimate.periodId != null ? String(estimate.periodId) : '',
    // Spot-flow fields saved on this sheet's row (PR #107): CP Date, Laycan and the voyage terms; Ops PIC is the
    // nomination's Operator (sheet GET header.operatorId).
    cpDate: estimate.cpDate ?? '',
    laycanFrom: estimate.laycanFrom ?? '',
    laycanTo: estimate.laycanTo ?? '',
    ...Object.fromEntries(VOYAGE_TERMS.map(([key]) => [key, estimate[key] ?? ''])),
    // Fields the TC Recap lets the user edit, editable here too and saved on this sheet's row (owner rule, 9 Dec).
    tcDate: estimate.tcDate ?? '',
    cpType: estimate.cpType ?? '',
    lawArbit: estimate.lawArbit ?? '',
    broCommPayable: estimate.broCommPayable ?? '',
    mastersName: estimate.mastersName ?? '',
    windForce: estimate.windForce ?? '',
    cpSpeed: estimate.cpSpeed ?? '',
    additInform: estimate.additInform ?? '',
    ...Object.fromEntries(VESSEL_PREFILL_KEYS.map((key) => [key, estimate[key] ?? ''])),
    operatorId: estimate.operatorId != null && String(estimate.operatorId) !== '0' ? String(estimate.operatorId) : '',
    otherExpenses: estimate.otherExpenses?.length ? form.otherExpenses : [{ ...EMPTY_WS_EXPENSE }],
    // Add Period (Extension) blocks: editable here and saved with the sheet (TC_PERIOD_EXT_JSON).
    tcPeriodExtensions: normalizeLoadedExtensions(estimate.tcPeriodExtensions),
  };
}

function VendorField({ label, value, options, onChange, disabled = false, note = null, clearable = false }) {
  return (
    <Field label={label} className={styles.wsVendorField}>
      <CardSelect
        options={withStoredOption(clearable ? withVendorClear(options) : options, value)}
        value={value == null ? '' : String(value)}
        onChange={(v) => onChange(v || '')}
        placeholder="Select from list"
        ariaLabel={label}
        disabled={disabled}
      />
      {note ? <span className={styles.muted}>{note}</span> : null}
    </Field>
  );
}

/**
 * TC Ops worksheet ("TC Cost Sheet") in the SOPF Edit TC Recap layout: sections on the left, Revenue / Expenses /
 * P&L on the right, the Spot Ops worksheet footer. Fields, maths and save stay the worksheet's (useTcCalcForm).
 *
 * onSave(payload, { finalStatus, reopen }) saves the sheet: Save { finalStatus: 0 }, Submit { finalStatus: 1 },
 * Re-Open on a closed sheet { finalStatus: 0, reopen: true }. validate(payload) returns blocking messages.
 */
export default function TcWorksheetView({
  initialDetail,
  overrideTcOutId = null,
  readOnly = false,
  sheetClosed = false,
  viewOnly = false,
  sheetName = '',
  listHref,
  pageTitle,
  onSave,
  validate = null,
  vendorLocks = null,
}) {
  const navigate = useNavigate();
  const alert = useAlert();
  const confirm = useConfirm();
  const { module } = useTcModule();
  const {
    detail,
    lookups,
    form,
    setForm,
    loading,
    error,
    setError,
    incomeTotal,
    tcInFinalHireage,
    totalExpenses,
    itineraryExpenseTotal,
    totals,
    isTcInOut,
    vendorOptions,
    setCalcField,
    patchHirePeriod,
    patchBunker,
    patchOffHire,
    buildSavePayload,
  } = useTcCalcForm({ initialDetail, tcOutId: overrideTcOutId, extendForm: extendWorksheetForm });
  const [saving, setSaving] = useState(false);
  const [tcInOpen, setTcInOpen] = useState(false);
  const [businessTypes, setBusinessTypes] = useState([]);
  const [vpModalOpen, setVpModalOpen] = useState(false);
  // Every internal / management user, active or not (Legacy getUserListForOp): names a saved PIC or Ops PIC
  // that the active-only lists no longer carry.
  const [allUsers, setAllUsers] = useState([]);
  useEffect(() => {
    let cancelled = false;
    fetchOpsTcOperators()
      .then((rows) => { if (!cancelled) setAllUsers(Array.isArray(rows) ? rows : []); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);
  // An Operator id with no user behind it (the nomination was sent to Ops with the server's USER_ID, 1 on prod)
  // shows as not picked and must be picked before Save. The server refuses such an id anyway (writeOpsPic).
  useEffect(() => {
    if (!allUsers.length || !form?.operatorId) return;
    if (knownOperatorId(form.operatorId, allUsers)) return;
    setForm((prev) => (prev ? { ...prev, operatorId: '' } : prev));
  }, [allUsers, form?.operatorId, setForm]);
  const [vpData, setVpData] = useState(null);
  const [vpLoading, setVpLoading] = useState(false);
  const [vpError, setVpError] = useState('');

  // Charterer, Chartering Team and PIC: management users only (updatecost_sheet_tc.php:231,279,291).
  const isMgmt = getUser()?.userType === 'mgmt_user';
  const businessTypeId = String(detail?.businessTypeId || '');
  const isDry = businessTypeId === '3';
  const vesselId = String(form?.vesselImoId || detail?.vesselImoId || detail?.vesselCode || '').trim();

  useEffect(() => {
    if (!businessTypeId) return undefined;
    let cancelled = false;
    fetchTcBusinessTypes(businessTypeId)
      .then((types) => { if (!cancelled) setBusinessTypes(types?.businessTypes || types || []); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [businessTypeId]);

  useEffect(() => {
    if (!vpModalOpen) return undefined;
    if (!vesselId) {
      setVpData(null);
      setVpError('Select a vessel to load Operated Vessels particulars.');
      return undefined;
    }
    let cancelled = false;
    (async () => {
      setVpLoading(true);
      setVpError('');
      try {
        const response = await fetchTankerParticulars(vesselId);
        if (!cancelled) setVpData(response);
      } catch (err) {
        if (!cancelled) {
          setVpData(null);
          setVpError(err.message || 'Failed to load vessel particulars.');
        }
      } finally {
        if (!cancelled) setVpLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [vpModalOpen, vesselId]);

  const results = useMemo(() => buildTcResultsRows({
    totals,
    totalExpenses,
    incomeTotal,
    itineraryExpenseTotal,
    otherExpenses: form?.otherExpenses,
    itineraryExpenses: form?.itineraryExpenses,
    contractType: form?.contractType,
    tcInExpenses: form?.tcInExpenses,
  }), [totals, totalExpenses, incomeTotal, itineraryExpenseTotal, form]);

  if (!form && loading) {
    return (
      <div className={`zafira-page ${styles.page}`}>
        <LoadingOverlay active label="Loading cost sheet…" />
      </div>
    );
  }
  if (!form) {
    return (
      <div className={`zafira-page ${styles.page}`}>
        {error ? <div className={styles.error}>{error}</div> : null}
      </div>
    );
  }

  const setField = (key, value) => {
    if (readOnly) return;
    setForm((prev) => ({ ...prev, [key]: value }));
  };
  const setCalc = (key, value) => {
    if (readOnly) return;
    setCalcField(key, value);
  };
  // Vessel pick, as on the TC Recap (handleSelectVessel): identity first, then the vessel's particulars.
  const handleSelectVessel = async (vessel) => {
    if (readOnly) return;
    if (!vessel) {
      setForm((prev) => clearVesselParticulars(prev));
      return;
    }
    const pickedId = vessel.id || vessel.vesselImoId;
    const pickedName = vessel.name || vessel.vesselName;
    setForm((prev) => applyVesselPrefill(clearVesselParticulars(prev), null, {
      id: pickedId,
      name: pickedName,
      businessTypeId: vessel.businessTypeId,
    }));
    try {
      const prefill = await fetchVesselEstimatePrefill(pickedId);
      if (prefill) setForm((prev) => applyVesselPrefill(prev, prefill, { id: pickedId, name: pickedName }));
    } catch {
      // Keep the vessel identity if the prefill fails.
    }
  };
  const setRows = (key, rows) => setForm((prev) => ({ ...prev, [key]: rows }));
  const patchRows = (key, index, patch) => {
    if (readOnly) return;
    setForm((prev) => ({ ...prev, [key]: updateRow(prev[key], index, patch) }));
  };
  const removeRow = (key, index, empty) => {
    if (readOnly) return;
    setForm((prev) => ({
      ...prev,
      [key]: prev[key].length > 1 ? prev[key].filter((_, i) => i !== index) : [{ ...empty }],
    }));
  };
  const addRow = (key, empty) => {
    if (readOnly) return;
    setForm((prev) => ({ ...prev, [key]: [...prev[key], { ...empty }] }));
  };

  const termValues = {
    laycanFrom: form.laycanFrom,
    laycanTo: form.laycanTo,
    exchangeCurrency: form.calc.exchangeCurrency,
    exchangeRate: form.calc.exchangeRate,
    delRangePort: form.delRangePort,
    reDelRange: form.reDelRange,
    ballastBonus: form.calc.ballastBonus,
    cveMonth: form.calc.cveMonth,
    ilohcUsd: form.calc.ilohcAmt,
    addComm: form.calc.addCommPct,
    brokerComm: form.calc.brokerCommPct,
    broCommPayable: form.broCommPayable || '',
  };
  const TERM_TO_CALC = {
    exchangeCurrency: 'exchangeCurrency',
    exchangeRate: 'exchangeRate',
    ballastBonus: 'ballastBonus',
    cveMonth: 'cveMonth',
    ilohcUsd: 'ilohcAmt',
    addComm: 'addCommPct',
    brokerComm: 'brokerCommPct',
  };
  const onTermChange = (key, value) => {
    if (LOCKED_TERMS.includes(key)) return;
    if (TERM_TO_CALC[key]) setCalc(TERM_TO_CALC[key], value);
    else setField(key, value);
  };

  // Period 1 Hire Amt and Off Hire Amount = days × rate × X-rate, as the TC Recap shows and saves them
  // (updatetcestimatecal.php) and as the panel totals and the saved trip amounts already count them.
  const xrate = resolveXRate(form.calc.exchangeRate);
  // The trip amount is the calculation's own row (unrounded dated days, × X-rate), the value the save stores.
  const hireRows = form.hirePeriods.map((row, index) => ({
    ...row,
    days: row.days || totals.hirePeriods?.[index]?.days || '',
    amount: totals.hirePeriods?.[index]?.amount ?? '',
  }));
  const offHireRows = form.offHires.map((row) => {
    const days = Number(row.days) || 0;
    const dated = hasDateValue(row.from) && hasDateValue(row.to);
    return {
      ...row,
      amount: formatDaysRateAmount(dated ? Number(days.toFixed(4)) : days, row.hireRate, {
        xrate,
        daysRaw: row.days,
        rateRaw: row.hireRate,
      }),
    };
  });
  const voyageLabels = Object.fromEntries(VOYAGE_TERMS);
  const voyageInput = (key) => (
    <TextInput key={key} label={voyageLabels[key]} value={form[key]} onChange={(v) => setField(key, v)} readOnly={readOnly} />
  );
  const sumRows = (rows, key) => rows.reduce((sum, row) => sum + (Number(row[key]) || 0), 0);
  const hireTotals = {
    rows: hireRows,
    totalDays: Number(sumRows(hireRows, 'days').toFixed(4)),
    totalAmt: sumRows(hireRows, 'amount').toFixed(2),
  };
  const offTotals = {
    totalDays: Number(sumRows(form.offHires, 'days').toFixed(4)),
    totalAmt: sumRows(offHireRows, 'amount').toFixed(2),
  };

  const patchOffBunkers = (offIndex, update) => {
    if (readOnly) return;
    setForm((prev) => {
      const offHires = [...prev.offHires];
      const offRow = offHires[offIndex];
      offHires[offIndex] = { ...offRow, ...update(offRow.bunkers || [], offRow) };
      return { ...prev, offHires };
    });
  };

  // Add Period (Extension) blocks: the TC Recap's handlers (TcFixtureFormPage.jsx patchExtension … addTcPeriodExtension).
  const blockAlert = async (kind, rows) => {
    const block = getTcAddRowBlockMessage(kind, rows || []);
    if (block) await alert({ title: 'Alert', message: block, confirmLabel: 'OK' });
    return Boolean(block);
  };
  const patchExtension = (extIndex, updater) => {
    if (readOnly) return;
    setForm((prev) => {
      const list = [...(prev.tcPeriodExtensions || [])];
      list[extIndex] = updater(list[extIndex] || emptyTcPeriodExtension());
      return { ...prev, tcPeriodExtensions: list };
    });
  };
  const addTcPeriodExtension = () => {
    if (readOnly) return;
    setForm((prev) => ({ ...prev, tcPeriodExtensions: [...(prev.tcPeriodExtensions || []), emptyTcPeriodExtension()] }));
  };
  const removeTcPeriodExtension = (extIndex) => {
    if (readOnly) return;
    setForm((prev) => ({
      ...prev,
      tcPeriodExtensions: (prev.tcPeriodExtensions || []).filter((_, i) => i !== extIndex),
    }));
  };
  const patchExtensionTerm = (extIndex, key, value) => patchExtension(extIndex, (period) => ({
    ...period,
    terms: { ...emptyTcPeriodTerms(), ...period.terms, [key]: value },
  }));
  const patchExtensionHire = (extIndex, hireIndex, patch) => patchExtension(extIndex, (period) => ({
    ...period,
    hirePeriods: updateRow(period.hirePeriods || [{ ...EXT_EMPTY_HIRE }], hireIndex, patch)
      .map((row) => resolveHirePeriod(row, period.terms?.exchangeRate ?? 1)),
  }));
  const addExtensionHire = async (extIndex) => {
    if (readOnly || await blockAlert('hirePeriods', form.tcPeriodExtensions?.[extIndex]?.hirePeriods)) return;
    patchExtension(extIndex, (period) => ({ ...period, hirePeriods: [...(period.hirePeriods || []), { ...EXT_EMPTY_HIRE }] }));
  };
  const patchExtensionOffHire = (extIndex, offIndex, patch) => patchExtension(extIndex, (period) => {
    const current = (period.offHires || [{ ...EXT_EMPTY_OFF }])[offIndex] || { ...EXT_EMPTY_OFF };
    const nextPatch = { ...patch };
    const has = (key) => Object.prototype.hasOwnProperty.call(patch, key);
    if ((has('from') || has('to')) && !has('hireRate')) {
      nextPatch.hireRate = hireRateForOffHireEvent({
        from: has('from') ? patch.from : current.from,
        to: has('to') ? patch.to : current.to,
        hirePeriods: period.hirePeriods,
        fallback: '',
      });
    }
    return {
      ...period,
      offHires: updateRow(period.offHires || [{ ...EXT_EMPTY_OFF }], offIndex, nextPatch)
        .map((row) => resolveOffHire(row, period.terms?.exchangeRate ?? 1)),
    };
  });
  const addExtensionOffHire = async (extIndex) => {
    const period = form.tcPeriodExtensions?.[extIndex] || emptyTcPeriodExtension();
    if (readOnly || await blockAlert('offHires', period.offHires)) return;
    patchExtension(extIndex, (p) => ({
      ...p,
      offHires: [
        ...(p.offHires || []),
        resolveOffHire({
          ...EXT_EMPTY_OFF,
          vendorId: form.charterer || '',
          hireRate: hireRateForOffHireEvent({ hirePeriods: p.hirePeriods, fallback: '' }),
        }),
      ],
    }));
  };
  const patchExtensionOffBunker = (extIndex, offIndex, bunkerIndex, patch) => patchExtension(extIndex, (period) => {
    const offHires = [...(period.offHires || [{ ...EXT_EMPTY_OFF }])];
    const offRow = { ...offHires[offIndex] };
    const bunkers = updateRow(offRow.bunkers || [], bunkerIndex, patch).map((row) => ({
      ...row,
      amount: resolveBunkerProductAmount(row.qty, row.price, { priorAmount: row.amount }),
    }));
    offHires[offIndex] = resolveOffHire({ ...offRow, bunkers });
    return { ...period, offHires };
  });
  const addExtensionOffBunkers = (extIndex, offIndex) => patchExtension(extIndex, (period) => {
    const offHires = [...(period.offHires || [{ ...EXT_EMPTY_OFF }])];
    const offRow = { ...offHires[offIndex] };
    const existing = offRow.bunkers || [];
    offHires[offIndex] = {
      ...offRow,
      bunkers: existing.length ? [...existing, { ...EXT_EMPTY_OFF_BUNKER }] : defaultOffHireBunkers(lookups?.bunkers),
      bunkersOpen: true,
    };
    return { ...period, offHires };
  });
  const removeExtensionOffBunker = (extIndex, offIndex, bunkerIndex) => patchExtension(extIndex, (period) => {
    const offHires = [...(period.offHires || [{ ...EXT_EMPTY_OFF }])];
    const offRow = { ...offHires[offIndex] };
    const bunkers = (offRow.bunkers || []).filter((_, i) => i !== bunkerIndex);
    offHires[offIndex] = { ...offRow, bunkers, bunkersOpen: bunkers.length > 0 ? offRow.bunkersOpen : false };
    return { ...period, offHires };
  });

  const onChartererChange = (value) => {
    if (readOnly || !isMgmt) return;
    setForm((prev) => ({
      ...prev,
      charterer: value,
      // setVendorForNetHire (updatecost_sheet_tc.php:3064): an empty Hire Income Vendor takes the charterer.
      calc: !prev.calc.ttlRevVendor && !vendorLocks?.hireIncome
        ? { ...prev.calc, ttlRevVendor: value }
        : prev.calc,
    }));
  };

  const handleSubmit = async (finalStatus) => {
    if (viewOnly) return;
    setError('');
    if (sheetClosed && finalStatus === 1) {
      await alert({ title: 'Alert', message: 'This TC Worksheet sheet is already closed.', confirmLabel: 'OK' });
      return;
    }
    // Re-Open sends the sheet as loaded (its fields are locked) and skips the Save/Submit checks, so a sheet
    // closed with a missing vendor can still be re-opened.
    const reopen = sheetClosed && finalStatus === 0;
    const built = buildSavePayload();
    // The saved off-hire amount carries the X-rate, as the TC Recap saves it.
    const payload = { ...built, offHires: offHireRows, form: { ...built.form, offHires: offHireRows } };
    const errors = validate && !reopen ? validate(payload) : [];
    if (errors.length) {
      await alert({ title: 'Missing Information', message: errors.join(' '), confirmLabel: 'OK' });
      return;
    }
    const confirmed = await confirm({
      title: 'Confirmation',
      message: sheetClosed && finalStatus === 0
        ? 'Re-open this TC Worksheet sheet for editing?'
        : 'Are you sure you have checked each entry ?',
      confirmLabel: 'OK',
      cancelLabel: 'Cancel',
    });
    if (!confirmed) return;

    setSaving(true);
    try {
      await onSave(payload, { finalStatus, reopen });
      // Clear overlay before alert — LoadingOverlay sits above the dialog and would block OK.
      setSaving(false);
      await alert({
        title: 'Success',
        message: finalStatus === 1
          ? 'TC Worksheet submitted successfully.'
          : sheetClosed
            ? 'TC Worksheet re-opened for editing.'
            : 'TC Worksheet saved successfully.',
        confirmLabel: 'OK',
      });
      navigate(`${listHref}${listHref.includes('?') ? '&' : '?'}msg=0`, { replace: true });
    } catch (err) {
      setSaving(false);
      const message = err.message || 'Failed to save TC Cost Sheet.';
      setError(message);
      await alert({ title: 'Error', message, confirmLabel: 'OK' });
    } finally {
      setSaving(false);
    }
  };

  const chartererAddress = resolveChartererAddress(lookups, form.charterer);
  const businessTypeLabel = (Array.isArray(businessTypes) ? businessTypes : [])
    .find((opt) => String(opt.id) === businessTypeId)?.name
    || (isDry ? 'Dry' : 'Tankers');
  const showTcInVendors = isTcInOut && shouldIncludeTcInInPayload(form.tcInExpenses);

  const renderBunkerTable = (side, kind, dirLabel) => (
    <TsecCard
      theme="mustard"
      className={side === 'del' ? styles.tsecMustardFirst : ''}
      tab={(
        <>
          Bunkers on
          {' '}
          <span className={styles.bgDirChip}>{dirLabel}</span>
        </>
      )}
    >
      <div className={styles.wsTableScroll} style={{ '--ws-min': '700px' }}>
      <div className={styles.fieldGrid} style={{ '--cols': '1fr 0.8fr 0.9fr 1.1fr 1fr 64px' }}>
        <div className={styles.fgHead}>Bunker Grade</div>
        <div className={styles.fgHead}>Qty (MT)</div>
        <div className={styles.fgHead}>Price (/MT)</div>
        <div className={styles.fgHead}>Bunker Date</div>
        <div className={styles.fgHead}>Amount</div>
        <div className={styles.fgHead} />
        {form[kind].map((row, index) => {
          const bunkerOptions = sortBunkersVlsfoFirst(lookups?.bunkers || []);
          const selected = row.bunkerId != null ? String(row.bunkerId) : '';
          const gradeName = bunkerOptions.find((opt) => String(opt.id) === selected)?.name || row.gradeName || '';
          return (
            <React.Fragment key={`${kind}-${index}`}>
              <div className={styles.fgCell}>
                <TableCardSelect
                  options={[
                    ...bunkerOptions,
                    ...(selected && !bunkerOptions.some((opt) => String(opt.id) === selected)
                      ? [{ id: selected, name: gradeName || `Grade #${selected}` }]
                      : []),
                  ]}
                  value={selected}
                  onChange={(v) => {
                    if (readOnly) return;
                    patchBunker(side, index, { bunkerId: v });
                  }}
                  disabled={readOnly}
                  className={gradeSelectClass(gradeName)}
                  placeholder="Select"
                  ariaLabel={`${dirLabel} bunker grade`}
                />
              </div>
              <div className={styles.fgCell}>
                <input
                  value={row.qty || ''}
                  onChange={(e) => { if (!readOnly) patchBunker(side, index, { qty: e.target.value }); }}
                  placeholder="0.00"
                  readOnly={readOnly}
                  className={readOnly ? styles.inputReadonly : undefined}
                />
              </div>
              <div className={styles.fgCell}>
                <input
                  value={row.price || ''}
                  onChange={(e) => { if (!readOnly) patchBunker(side, index, { price: e.target.value }); }}
                  placeholder="0.00"
                  readOnly={readOnly}
                  className={readOnly ? styles.inputReadonly : undefined}
                />
              </div>
              <div className={styles.fgCell}>
                <DmyDateInput
                  value={row.bunkerDate || ''}
                  onChange={(value) => { if (!readOnly) patchBunker(side, index, { bunkerDate: value }); }}
                  disabled={readOnly}
                />
              </div>
              <div className={styles.fgCell}>
                <input value={row.amount || ''} readOnly className={styles.inputReadonly} placeholder="0.00" />
              </div>
              <div className={styles.fgCell}>
                {!readOnly ? (
                  <div className="rowActions">
                    <RowAddButton title="Add bunker row" onClick={() => addRow(kind, EMPTY_BUNKER)} />
                    <RowDelButton title="Delete row" onClick={() => removeRow(kind, index, EMPTY_BUNKER)} />
                  </div>
                ) : null}
              </div>
            </React.Fragment>
          );
        })}
      </div>
      </div>
      <div className={styles.tsecTotalRow}>
        <span className={styles.tsecTotalLabel}>Total</span>
        <span>{(side === 'del' ? totals.delBunkerTotal : totals.reDelBunkerTotal) || '0.00'}</span>
      </div>
    </TsecCard>
  );

  // Expense Desc. / Pre-TC Expense Description: Legacy #selOwRel lists every active owner-related cost after
  // "---Select from list---" (so a pick can be cleared). A cost saves its code (LASER_CODE); one without a code saves
  // its name, as the TC Recap does (Legacy posts '' and loses the pick). Older lookups without the full list fall
  // back to the coded list.
  // TC In popup: a PIC / Ops PIC who is no longer active keeps its name (active list + that user), whether it is
  // stored on the TC In recap or copied from this sheet when the popup starts empty (tcInRecapCalcs seeds them from
  // charteringPic1 and charOperation / charteringPic2 / opsPic).
  const tcInIds = form.tcInExpenses?.identifiers || {};
  const tcInSeedIds = [
    tcInIds.charteringPic, tcInIds.opsPic,
    form.charteringPic1, detail?.charteringPic1, detail?.charteringPic, detail?.charOperation, detail?.charteringPic2, detail?.opsPic,
  ];
  const tcInLookups = lookups && {
    ...lookups,
    charteringPics: tcInSeedIds.reduce((list, id) => withStoredOption(list, id, allUsers), lookups.charteringPics || []),
  };
  // The header values as they stand on the sheet, as the TC Recap passes its form.
  const tcInDetail = detail && {
    ...detail,
    businessTypeName: detail.businessTypeName || businessTypeLabel,
    cpDate: form.cpDate ?? detail.cpDate,
    charteringTeam: form.charteringTeam ?? detail.charteringTeam,
    charteringPic1: form.charteringPic1 ?? detail.charteringPic1,
  };

  const expenseDescOptions = withVendorClear(lookups?.ownerRelatedCostList
    ? lookups.ownerRelatedCostList.map((cost) => ({ id: String(cost.code || cost.name || ''), name: cost.name }))
      .filter((option) => option.id)
    : lookups?.ownerRelatedCosts || []);

  return (
    <div className={`zafira-page ${styles.page} ${styles.worksheetPage} ${styles.wsPage}`}>
      <TcFormHeaderActions
        disabled={saving}
        // Bainbridge shows its TC In Expenses button on every sheet (updatecost_sheet_tc.php:1055).
        showTcInRecap
        tcInRecapLabel={readOnly ? 'View TC In Hire Recap' : 'Add TC In Hire Recap'}
        onTcInRecap={() => setTcInOpen(true)}
      />
      {loading || saving ? <LoadingOverlay active label={saving ? 'Saving…' : 'Loading cost sheet…'} /> : null}
      {error ? <div className={styles.error}>{error}</div> : null}
      <h3 className={styles.title}>{pageTitle}</h3>

      <form
        className={styles.worksheetForm}
        onSubmit={(event) => {
          event.preventDefault();
          // Closed sheets: Enter must not save; use Re-Open Worksheet.
          if (readOnly) return;
          handleSubmit(0);
        }}
      >
        <div className={`${styles.estLayout} ${readOnly ? styles.viewModeLock : ''}`.trim()}>
          <div className={styles.estLhs}>
            <CollapsiblePanel title="Recap Identifiers" defaultOpen className={styles.estCard} icon={SECTION_ICONS.identifiers}>
              <div className={`${styles.denseGrid} ${styles.dense7}`}>
                <Field label="Contract Type">
                  <CardSelect
                    options={CONTRACT_TYPE_OPTIONS}
                    value={form.contractType || 'tcout'}
                    onChange={(v) => setField('contractType', v || 'tcout')}
                    placeholder="Select contract type"
                    ariaLabel="Contract type"
                    disabled={readOnly}
                  />
                  {isTcInOut ? (
                    <div className={styles.subCharterBadge} aria-live="polite">⚠ Sub-Charter</div>
                  ) : null}
                </Field>
                <TextInput label="Business Type" value={businessTypeLabel} readOnly />
                <Field label="Vessel *">
                  {readOnly ? (
                    <input value={form.vesselName || detail?.vesselName || ''} readOnly className={styles.inputReadonly} />
                  ) : (
                    <VesselSearchSelect value={form.vesselImoId} label={form.vesselName} onSelect={handleSelectVessel} />
                  )}
                </Field>
                <TextInput label="Vessel Type" value={form.vesselType || ''} readOnly />
                <DateField label="CP Date" value={form.cpDate} onChange={(v) => setField('cpDate', v || '')} disabled={readOnly} />
                <TextInput label="TC No." value={detail?.tcNo || ''} readOnly />
                {/* Management users only (updatecost_sheet_tc.php:285, :300); others see the saved name. */}
                <Field label="Chartering Team">
                  <CardSelect
                    options={lookups?.charteringTeams || []}
                    value={normalizeCharteringTeam(form.charteringTeam)}
                    onChange={(v) => setField('charteringTeam', normalizeCharteringTeam(v))}
                    placeholder="Select chartering team"
                    ariaLabel="Chartering team"
                    disabled={!isMgmt || readOnly}
                  />
                </Field>
                <Field label="Chartering PIC">
                  <CardSelect
                    // Active users (getUserListForChartering); a saved inactive user keeps its name.
                    options={withStoredOption(lookups?.charteringPics || [], form.charteringPic1, allUsers)}
                    value={form.charteringPic1 && String(form.charteringPic1) !== '0' ? String(form.charteringPic1) : ''}
                    onChange={(v) => setField('charteringPic1', v || '')}
                    placeholder="Select PIC"
                    ariaLabel="Chartering PIC"
                    disabled={!isMgmt || readOnly}
                  />
                </Field>
                {/* Operator, as Bainbridge's worksheet labels and saves it (updatecost_sheet_tc.php:335-337), required, any
                    user; the Ops TC grid's operator list (getUserListForOp: internal and management users). The TC
                    Recap's "Ops PIC" is a different field (SEL_CHAR_OPER). */}
                <Field label="Operator *" className={styles.opsPicItem}>
                  <CardSelect
                    options={withStoredOption(allUsers, form.operatorId)}
                    value={form.operatorId || ''}
                    onChange={(v) => setField('operatorId', v || '')}
                    placeholder="Select Operator"
                    ariaLabel="Operator"
                    disabled={readOnly}
                  />
                </Field>
                <Field label="Link Period Contract" className={styles.lpcItem}>
                  <PeriodConnectSelect
                    options={lookups?.periodContracts || []}
                    value={form.periodId && form.periodId !== '0' ? form.periodId : ''}
                    onChange={(v) => setField('periodId', v && String(v) !== '0' ? String(v) : '')}
                    disabled={readOnly}
                    placeholder="Select"
                    charterers={lookups?.charterers || []}
                    addHref={periodContractAppPath(module, 'add')}
                  />
                </Field>
              </div>
              <div className={`${styles.denseGrid} ${styles.dense7}`} style={{ marginTop: 12 }}>
                <TextInput label="Sheet" value={sheetName} readOnly />
                <DateField label="Date" value={form.tcDate} onChange={(v) => setField('tcDate', v || '')} disabled={readOnly} />
                <TextInput label="Trip TC" value={form.calc.tripTc} onChange={(v) => setCalc('tripTc', v)} readOnly={readOnly} />
                <TextInput label="Period" value={form.calc.period} onChange={(v) => setCalc('period', v)} readOnly={readOnly} />
                <TextInput label="No. of Trips" value={form.calc.noOfTrip} onChange={(v) => setCalc('noOfTrip', v)} readOnly={readOnly} />
              </div>
            </CollapsiblePanel>

            <CollapsiblePanel title="CP Information" defaultOpen={false} className={styles.estCard} icon={SECTION_ICONS.cp}>
              <div className={styles.cpInfoGrid}>
                <Field label="CP Type" className={styles.cpNarrowItem}>
                  <CardSelect
                    options={withStoredOption(lookups?.cpTypes || [], form.cpType)}
                    value={form.cpType || ''}
                    onChange={(v) => setField('cpType', v || '')}
                    placeholder="Select CP type"
                    ariaLabel="CP type"
                    disabled={readOnly}
                  />
                </Field>
                <Field label="Law / Arbitration" className={styles.cpNarrowItem}>
                  <CardSelect
                    options={withStoredOption(lookups?.lawArbitration || [], form.lawArbit)}
                    value={form.lawArbit || ''}
                    onChange={(v) => setField('lawArbit', v || '')}
                    placeholder="Select"
                    ariaLabel="Law arbitration"
                    disabled={readOnly}
                  />
                </Field>
                <Field label="Charterer" className={styles.cpChartererItem}>
                  {/* Management users only (updatecost_sheet_tc.php:231). */}
                  <CardSelect
                    options={withStoredOption(lookups?.charterers || [], form.charterer)}
                    value={form.charterer || ''}
                    onChange={(v) => onChartererChange(v || '')}
                    placeholder="Select charterer"
                    ariaLabel="Charterer"
                    disabled={!isMgmt || readOnly}
                  />
                </Field>
                <Field label="Charterers' Address" className={styles.cpAddressItem}>
                  <input
                    value={chartererAddress}
                    readOnly
                    className={`${styles.inputReadonly} ${styles.wsWideOnly}`}
                    placeholder="Display from Vendor"
                    title={chartererAddress || undefined}
                  />
                  {/* Tablets and phones: the same value, wrapped so the whole address reads. */}
                  <div className={styles.wsNarrowValue} aria-hidden="true">{chartererAddress || 'Display from Vendor'}</div>
                </Field>
              </div>
            </CollapsiblePanel>

            <CollapsiblePanel title="TC Details" defaultOpen className={styles.estCard} icon={SECTION_ICONS.tcDetails}>
              <div className={styles.tcdPeriods}>
                <TcPeriodBlock
                  isPrimary
                  terms={termValues}
                  onTermChange={onTermChange}
                  lockedTerms={LOCKED_TERMS}
                  laycanWithTime={false}
                  termSlots={{
                    afterExchangeRate: (
                      // updatecost_sheet_tc.php:745 txtDailyGrossHireUSD_ is editable; saved as DAILY_GROSS_HIRE_EST.
                      <TextInput
                        label="Hire Fixed Period PDPR"
                        value={form.calc.dailyGrossHire}
                        onChange={(v) => setCalc('dailyGrossHire', v)}
                        readOnly={readOnly}
                      />
                    ),
                    afterAddComm: (
                      <VendorField
                        label="Add Comm Vendor"
                        value={form.calc.addCommVendor}
                        options={vendorOptions}
                        onChange={(v) => setCalc('addCommVendor', v)}
                        disabled={readOnly}
                        clearable
                      />
                    ),
                    afterBrokerComm: (
                      // Bainbridge renders this picker readonly (updatecost_sheet_tc.php:775); the owner's Spot rule
                      // makes it editable on an open sheet, locked like Hire Income Vendor once a hire invoice is
                      // sent for approval.
                      <VendorField
                        label="Charterers side Broker Vendor"
                        value={form.calc.brokerCommVendor}
                        options={vendorOptions}
                        onChange={(v) => setCalc('brokerCommVendor', v)}
                        disabled={readOnly || Boolean(vendorLocks?.hireIncome)}
                        clearable
                        note={vendorLocks?.hireIncome ? 'Locked: a hire invoice has been sent for approval.' : null}
                      />
                    ),
                    end: (
                      <VendorField
                        label="Hire Income Vendor"
                        value={form.calc.ttlRevVendor}
                        options={vendorOptions}
                        onChange={(v) => setCalc('ttlRevVendor', v)}
                        disabled={readOnly || Boolean(vendorLocks?.hireIncome)}
                        note={vendorLocks?.hireIncome ? 'Locked: a hire invoice has been sent for approval.' : null}
                      />
                    ),
                  }}
                  hirePeriods={form.hirePeriods}
                  hireTotals={hireTotals}
                  onPatchHire={(index, patch) => { if (!readOnly) patchHirePeriod(index, patch); }}
                  onAddHire={() => addRow('hirePeriods', EMPTY_HIRE)}
                  onRemoveHire={(index) => removeRow('hirePeriods', index, EMPTY_HIRE)}
                  offHires={offHireRows}
                  offTotals={offTotals}
                  onPatchOff={(index, patch) => { if (!readOnly) patchOffHire(index, patch); }}
                  onAddOff={() => addRow('offHires', EMPTY_OFF)}
                  onRemoveOff={(index) => removeRow('offHires', index, EMPTY_OFF)}
                  onPatchOffBunker={(offIndex, bunkerIndex, patch) => patchOffBunkers(offIndex, (bunkers) => ({
                    bunkers: updateRow(bunkers, bunkerIndex, patch).map((row) => ({
                      ...row,
                      amount: resolveBunkerProductAmount(row.qty, row.price, { priorAmount: row.amount }),
                    })),
                  }))}
                  onAddOffBunkers={(offIndex) => patchOffBunkers(offIndex, (bunkers) => ({
                    bunkers: bunkers.length
                      ? [...bunkers, { ...EMPTY_OFF_BUNKER }]
                      : defaultOffHireBunkers(lookups?.bunkers),
                    bunkersOpen: true,
                  }))}
                  onRemoveOffBunker={(offIndex, bunkerIndex) => patchOffBunkers(offIndex, (bunkers, offRow) => {
                    const next = bunkers.filter((_, i) => i !== bunkerIndex);
                    return { bunkers: next, bunkersOpen: next.length > 0 ? offRow.bunkersOpen : false };
                  })}
                  resolveHirePeriod={(row) => row}
                  resolveOffHire={(row) => row}
                  emptyHire={{ ...EMPTY_HIRE }}
                  emptyOff={{ ...EMPTY_OFF }}
                  emptyOffBunker={{ ...EMPTY_OFF_BUNKER }}
                  currencyOptions={lookups?.currencies || []}
                  payableByOptions={lookups?.payableBy || []}
                  vendorOptions={vendorOptions}
                  bunkerOptions={lookups?.bunkers || []}
                  gradeSelectClass={gradeSelectClass}
                  sortBunkersVlsfoFirst={sortBunkersVlsfoFirst}
                  hideOffHireCharterer
                  tripTableClassName={styles.wsTripScroll}
                  offListClassName={styles.wsOffScroll}
                  readOnly={readOnly}
                />
                {form.tcPeriodExtensions.map((period, extIndex) => {
                  const extRate = period.terms?.exchangeRate ?? form.calc.exchangeRate;
                  return (
                    <TcPeriodBlock
                      key={`tc-period-ext-${extIndex}`}
                      periodNumber={extIndex + 2}
                      onRemove={() => removeTcPeriodExtension(extIndex)}
                      terms={{ ...emptyTcPeriodTerms(), ...period.terms }}
                      // Locked as on Period 1: the worksheet does not edit Laycan or Brokerage Paid By.
                      lockedTerms={EXT_LOCKED_TERMS}
                      laycanWithTime={false}
                      onTermChange={(key, value) => {
                        if (!EXT_LOCKED_TERMS.includes(key)) patchExtensionTerm(extIndex, key, value);
                      }}
                      hirePeriods={period.hirePeriods}
                      hireTotals={summarizeHirePeriodRows(period.hirePeriods, extRate)}
                      onPatchHire={(hireIndex, patch) => patchExtensionHire(extIndex, hireIndex, patch)}
                      onAddHire={() => addExtensionHire(extIndex)}
                      onRemoveHire={(hireIndex) => patchExtension(extIndex, (p) => ({
                        ...p,
                        hirePeriods: (p.hirePeriods || []).length > 1
                          ? p.hirePeriods.filter((_, i) => i !== hireIndex)
                          : [{ ...EXT_EMPTY_HIRE }],
                      }))}
                      offHires={period.offHires}
                      offTotals={summarizeOffHireRows(period.offHires, extRate)}
                      onPatchOff={(offIndex, patch) => patchExtensionOffHire(extIndex, offIndex, patch)}
                      onAddOff={() => addExtensionOffHire(extIndex)}
                      onRemoveOff={(offIndex) => patchExtension(extIndex, (p) => ({
                        ...p,
                        offHires: (p.offHires || []).length > 1
                          ? p.offHires.filter((_, i) => i !== offIndex)
                          : [{ ...EXT_EMPTY_OFF }],
                      }))}
                      onPatchOffBunker={(offIndex, bIndex, patch) => patchExtensionOffBunker(extIndex, offIndex, bIndex, patch)}
                      onAddOffBunkers={(offIndex) => addExtensionOffBunkers(extIndex, offIndex)}
                      onRemoveOffBunker={(offIndex, bIndex) => removeExtensionOffBunker(extIndex, offIndex, bIndex)}
                      resolveHirePeriod={(row) => resolveHirePeriod(row, extRate)}
                      resolveOffHire={(row) => resolveOffHire(row, extRate)}
                      emptyHire={{ ...EXT_EMPTY_HIRE }}
                      emptyOff={{ ...EXT_EMPTY_OFF }}
                      emptyOffBunker={{ ...EXT_EMPTY_OFF_BUNKER }}
                      currencyOptions={lookups?.currencies || []}
                      payableByOptions={lookups?.payableBy || []}
                      vendorOptions={vendorOptions}
                      bunkerOptions={lookups?.bunkers || []}
                      gradeSelectClass={gradeSelectClass}
                      sortBunkersVlsfoFirst={sortBunkersVlsfoFirst}
                      hideOffHireCharterer
                      tripTableClassName={styles.wsTripScroll}
                      offListClassName={styles.wsOffScroll}
                      readOnly={readOnly}
                    />
                  );
                })}
              </div>
              {!readOnly ? (
                <RowAddButton label="Add Period (Extension)" className={styles.addPeriodBtn} onClick={addTcPeriodExtension} />
              ) : null}
            </CollapsiblePanel>

            <CollapsiblePanel title="TC Expenses" defaultOpen={false} className={styles.estCard} icon={SECTION_ICONS.expenses}>
              <TsecCard theme="navy" tab="TC Expenses">
                <div className={styles.wsTableScroll} style={{ '--ws-min': '900px' }}>
                <div className={styles.fieldGrid} style={{ '--cols': '1.4fr 1fr 0.9fr 0.9fr 1.3fr 64px' }}>
                  <div className={styles.fgHead}>Expense Desc.</div>
                  <div className={styles.fgHead}>Account</div>
                  <div className={styles.fgHead}>Add to Total</div>
                  <div className={styles.fgHead}>Expense Amt</div>
                  <div className={styles.fgHead}>Vendor</div>
                  <div className={styles.fgHead} />
                  {form.otherExpenses.map((row, index) => (
                    <React.Fragment key={`exp-${index}`}>
                      <div className={styles.fgCell}>
                        <TableCardSelect
                          options={withStoredOption(expenseDescOptions, row.description)}
                          value={row.description ? String(row.description) : ''}
                          // markCheckBox (updatecost_sheet_tc.php:954): any change ticks Add to TTL; nothing clears it.
                          onChange={(v) => patchRows('otherExpenses', index, { description: v || '', addToTotal: true })}
                          disabled={readOnly}
                          placeholder="Select"
                          ariaLabel={`TC expense ${index + 1} description`}
                        />
                      </div>
                      <div className={styles.fgCell}>
                        <TableCardSelect
                          options={withStoredOption(lookups?.expenseTypes || [], row.expenseTypeId)}
                          value={row.expenseTypeId ? String(row.expenseTypeId) : ''}
                          onChange={(v) => patchRows('otherExpenses', index, { expenseTypeId: v || '' })}
                          disabled={readOnly}
                          placeholder="Select"
                          ariaLabel={`TC expense ${index + 1} account`}
                        />
                      </div>
                      <div className={styles.fgCell}>
                        <input
                          type="checkbox"
                          className={styles.expenseChk}
                          checked={row.addToTotal === true}
                          onChange={(e) => patchRows('otherExpenses', index, { addToTotal: e.target.checked })}
                          disabled={readOnly}
                          title="Add to total"
                          aria-label={`TC expense ${index + 1} add to total`}
                        />
                      </div>
                      <div className={styles.fgCell}>
                        <input
                          value={row.amount || ''}
                          onChange={(e) => patchRows('otherExpenses', index, { amount: e.target.value })}
                          placeholder="0.00"
                          readOnly={readOnly}
                          className={readOnly ? styles.inputReadonly : undefined}
                          aria-label={`TC expense ${index + 1} amount`}
                        />
                      </div>
                      <div className={styles.fgCell}>
                        <TableCardSelect
                          options={withStoredOption(withVendorClear(vendorOptions), row.vendor)}
                          value={row.vendor ? String(row.vendor) : ''}
                          onChange={(v) => patchRows('otherExpenses', index, { vendor: v || '' })}
                          disabled={readOnly}
                          placeholder="Select from list"
                          ariaLabel={`TC expense ${index + 1} vendor`}
                        />
                      </div>
                      <div className={styles.fgCell}>
                        {!readOnly ? (
                          <div className="rowActions">
                            <RowAddButton title="Add expense" onClick={() => addRow('otherExpenses', EMPTY_WS_EXPENSE)} />
                            <RowDelButton title="Delete row" onClick={() => removeRow('otherExpenses', index, EMPTY_WS_EXPENSE)} />
                          </div>
                        ) : null}
                      </div>
                    </React.Fragment>
                  ))}
                </div>
                </div>

                <div className={styles.oiSection}>
                  <div className={styles.oiChipRow}>
                    <span className={styles.oiChip}>Other Income</span>
                  </div>
                  <div className={styles.oiOutline}>
                    <div className={styles.fieldGrid} style={{ '--cols': '1.6fr 1fr 1.3fr 64px' }}>
                      <div className={styles.fgHead}>Description</div>
                      <div className={styles.fgHead}>Amount</div>
                      <div className={styles.fgHead}>Vendor</div>
                      <div className={styles.fgHead} />
                      {form.otherIncome.map((row, index) => (
                        <React.Fragment key={`oi-${index}`}>
                          <div className={styles.fgCell}>
                            <input
                              value={row.description || ''}
                              onChange={(e) => patchRows('otherIncome', index, { description: e.target.value })}
                              placeholder="Description"
                              readOnly={readOnly}
                              className={readOnly ? styles.inputReadonly : undefined}
                              aria-label={`Other income ${index + 1} description`}
                            />
                          </div>
                          <div className={styles.fgCell}>
                            <input
                              value={row.amount || ''}
                              onChange={(e) => patchRows('otherIncome', index, { amount: e.target.value })}
                              placeholder="0.00"
                              readOnly={readOnly}
                              className={readOnly ? styles.inputReadonly : undefined}
                              aria-label={`Other income ${index + 1} amount`}
                            />
                          </div>
                          <div className={styles.fgCell}>
                            <TableCardSelect
                              options={withStoredOption(withVendorClear(vendorOptions), row.vendor)}
                              value={row.vendor ? String(row.vendor) : ''}
                              onChange={(v) => patchRows('otherIncome', index, { vendor: v || '' })}
                              disabled={readOnly}
                              placeholder="Select from list"
                              ariaLabel={`Other income ${index + 1} vendor`}
                            />
                          </div>
                          <div className={styles.fgCell}>
                            {!readOnly ? (
                              <div className="rowActions">
                                <RowAddButton title="Add other income" onClick={() => addRow('otherIncome', EMPTY_INCOME)} />
                                <RowDelButton title="Delete row" onClick={() => removeRow('otherIncome', index, EMPTY_INCOME)} />
                              </div>
                            ) : null}
                          </div>
                        </React.Fragment>
                      ))}
                    </div>
                  </div>
                </div>

                {isTcInOut ? (
                  <div style={{ marginTop: 16 }}>
                    <div className={styles.tcInButtonRow}>
                      <strong>TC In Expenses</strong>
                      <span className={styles.muted}>Final Hire-age: {Number(tcInFinalHireage || 0).toFixed(2)}</span>
                    </div>
                    {showTcInVendors ? (
                      <TcInVendorFields
                        tcIn={form.tcInExpenses}
                        options={vendorOptions}
                        finalLocked={Boolean(vendorLocks?.finalHireage)}
                        readOnly={readOnly}
                        tableWrapClassName={styles.wsTableScroll}
                        onChange={(patch) => {
                          if (readOnly) return;
                          setForm((prev) => ({ ...prev, tcInExpenses: { ...prev.tcInExpenses, ...patch } }));
                        }}
                      />
                    ) : null}
                  </div>
                ) : null}

                <div className={styles.tsecTotalRow}>
                  <span className={styles.tsecTotalLabel}>Total Expenses</span>
                  <span>{formatResult(totalExpenses)}</span>
                </div>
              </TsecCard>
            </CollapsiblePanel>

            <CollapsiblePanel title="Vessel Particulars" defaultOpen={false} className={styles.estCard} icon={SECTION_ICONS.vessel}>
              <div className={`${styles.subBlockLabel} ${styles.subBlockLabelFirst}`}>Primary Data</div>
              <div className={`${styles.denseGrid} ${styles.dense9}`}>
                <TextInput label="Master's Name" value={form.mastersName} onChange={(v) => setField('mastersName', v)} readOnly={readOnly} />
                {/* The rest follow the Vessel pick, as on the TC Recap. */}
                <TextInput label="Vessel Code" value={form.vesselCode || form.vesselImoId || ''} readOnly />
                <TextInput label="IMO Number" value={form.imoNo} readOnly />
                <TextInput label="Year Built" value={form.yearBuild} readOnly />
                <TextInput label="Flag" value={form.flag1 || form.flag} readOnly />
                <TextInput label="Summer DWT (MT)" value={form.summerDwt} readOnly />
                <TextInput label="Summer Draft (M)" value={form.summerDraft} readOnly />
                <TextInput label="LOA (M)" value={form.loa1} readOnly />
                <TextInput label="Extreme Breadth (M)" value={form.breadth} readOnly />
                <TextInput label="GRT" value={form.grossTonn} readOnly />
                <TextInput label="NRT" value={form.netTonn} readOnly />
              </div>
              {!isDry ? (
                <>
                  <div className={`${styles.subBlockLabel} ${styles.subBlockLabelPadAbove}`}>Tanker Particulars</div>
                  <div className={`${styles.denseGrid} ${styles.dense9}`}>
                    <TextInput label="Cargo Tank Capacity (CBM)" value={form.cargoTankCap} readOnly />
                    <TextInput label="No. of Grades (Double V/V Seg)" value={form.noOfGrades} readOnly />
                    <TextInput label="No. of Cargo Pump (Main)" value={form.noOfCargoPumps} readOnly />
                    <TextInput label="Total SBT Capacity (CBM)" value={form.totalSbtCap} readOnly />
                    <TextInput label="Cargo Pump Main Cap (CBM/HR)" value={form.cargoPumpCap} readOnly />
                  </div>
                </>
              ) : null}
              <button
                type="button"
                className={`${styles.connectBtn} ${styles.vpFullBtn} ${styles.viewModeAllow}`}
                title="Opens the full vessel particulars"
                onClick={() => setVpModalOpen(true)}
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ width: 13, height: 13 }}>
                  <rect x="4" y="4" width="16" height="16" rx="2.5" />
                  <path d="M4 9.5h16" />
                  <path d="M8 4v3M16 4v3" />
                </svg>
                <span>Full Vessel Particulars</span>
              </button>
            </CollapsiblePanel>

            <CollapsiblePanel title="Pre-TC Details" defaultOpen={false} className={styles.estCard} icon={SECTION_ICONS.preTc}>
              <TsecCard theme="lblue" tab="Itinerary">
                <div className={styles.tsecItineraryGrid}>
                  {['from', 'to'].map((side) => (
                    <React.Fragment key={side}>
                      <TextInput
                        label={side === 'from' ? 'From' : 'To'}
                        value={form.itinerary[side].place}
                        onChange={(v) => setField('itinerary', {
                          ...form.itinerary,
                          [side]: { ...form.itinerary[side], place: v.slice(0, 255) },
                        })}
                        readOnly={readOnly}
                      />
                      <DateField
                        label="Date/Time"
                        value={form.itinerary[side].date}
                        onChange={(v) => setField('itinerary', {
                          ...form.itinerary,
                          [side]: { ...form.itinerary[side], date: v },
                        })}
                        disabled={readOnly}
                      />
                      <Field label="Notes">
                        <textarea
                          value={form.itinerary[side].notes || ''}
                          onChange={(e) => setField('itinerary', {
                            ...form.itinerary,
                            [side]: { ...form.itinerary[side], notes: e.target.value },
                          })}
                          placeholder="Notes..."
                          readOnly={readOnly}
                          className={readOnly ? styles.inputReadonly : undefined}
                          rows={2}
                        />
                      </Field>
                    </React.Fragment>
                  ))}
                </div>
              </TsecCard>

              <TsecCard theme="navy" tab="Expenses">
                <div className={styles.wsTableScroll} style={{ '--ws-min': '720px' }}>
                <div className={styles.fieldGrid} style={{ '--cols': '1fr 1.3fr 0.9fr 1.4fr 64px' }}>
                  <div className={styles.fgHead}>Expense Type</div>
                  <div className={styles.fgHead}>Expense Description</div>
                  <div className={styles.fgHead}>Amount</div>
                  <div className={styles.fgHead}>Notes</div>
                  <div className={styles.fgHead} />
                  {form.itineraryExpenses.map((row, index) => (
                    <React.Fragment key={`itin-exp-${index}`}>
                      <div className={styles.fgCell}>
                        <TableCardSelect
                          options={withStoredOption(OWNER_CHARTERER_OPTIONS, row.expenseType)}
                          value={row.expenseType || ''}
                          onChange={(v) => patchRows('itineraryExpenses', index, { expenseType: v || '' })}
                          disabled={readOnly}
                          className={ownerChipClass(row.expenseType)}
                          placeholder="Select"
                          ariaLabel={`Pre-TC expense ${index + 1} type`}
                        />
                      </div>
                      <div className={styles.fgCell}>
                        <TableCardSelect
                          options={withStoredOption(expenseDescOptions, row.description)}
                          value={row.description ? String(row.description) : ''}
                          onChange={(v) => patchRows('itineraryExpenses', index, { description: v || '' })}
                          disabled={readOnly}
                          placeholder="Select from list"
                          ariaLabel={`Pre-TC expense ${index + 1} description`}
                        />
                      </div>
                      <div className={styles.fgCell}>
                        <input
                          value={row.amount || ''}
                          onChange={(e) => patchRows('itineraryExpenses', index, { amount: e.target.value })}
                          readOnly={readOnly}
                          className={readOnly ? styles.inputReadonly : undefined}
                          placeholder="0.00"
                          aria-label={`Pre-TC expense ${index + 1} amount`}
                        />
                      </div>
                      <div className={styles.fgCell}>
                        <input
                          value={row.notes || ''}
                          onChange={(e) => patchRows('itineraryExpenses', index, { notes: e.target.value })}
                          readOnly={readOnly}
                          className={readOnly ? styles.inputReadonly : undefined}
                          placeholder="Notes"
                          aria-label={`Pre-TC expense ${index + 1} notes`}
                        />
                      </div>
                      <div className={styles.fgCell}>
                        {!readOnly ? (
                          <div className="rowActions">
                            <RowAddButton title="Add expense" onClick={() => addRow('itineraryExpenses', EMPTY_ITIN_EXP)} />
                            <RowDelButton title="Delete row" onClick={() => removeRow('itineraryExpenses', index, EMPTY_ITIN_EXP)} />
                          </div>
                        ) : null}
                      </div>
                    </React.Fragment>
                  ))}
                </div>
                </div>
                <div className={styles.tsecTotalRow}>
                  <span className={styles.tsecTotalLabel}>Total</span>
                  <span>{itineraryExpenseTotal.toFixed(2)}</span>
                </div>
              </TsecCard>
            </CollapsiblePanel>

            <CollapsiblePanel title="Bunkers" defaultOpen={false} className={styles.estCard} icon={SECTION_ICONS.bunkers}>
              {/* Delivery and Redelivery stay independent on the worksheet (no Delivery-to-Redelivery copy). */}
              {renderBunkerTable('del', 'deliveryBunkers', 'Delivery')}
              {renderBunkerTable('redel', 'redeliveryBunkers', 'Redelivery')}
            </CollapsiblePanel>

            <CollapsiblePanel title="TC Terms for Voyage" defaultOpen={false} className={styles.estCard} icon={SECTION_ICONS.terms}>
              <div className={`${styles.subBlockLabel} ${styles.subBlockLabelFirst}`}>Sea Passage</div>
              <div className={styles.denseGrid}>
                <TextInput label="Wind Force" value={form.windForce} onChange={(v) => setField('windForce', v)} readOnly={readOnly} />
                {voyageInput('speedLaden')}
                {voyageInput('speedBallast')}
                <TextInput label="CP Speed" value={form.cpSpeed} onChange={(v) => setField('cpSpeed', v)} readOnly={readOnly} />
                {voyageInput('foConsLaden')}
                {voyageInput('doConsLaden')}
                {voyageInput('foConsBallast')}
                {voyageInput('doConsBallast')}
              </div>
              <div className={styles.subBlockLabel}>Port</div>
              <div className={styles.denseGrid}>
                {voyageInput('foConsLdg')}
                {voyageInput('doConsLdg')}
                {voyageInput('foConsDisch')}
                {voyageInput('doConsDisch')}
                {voyageInput('foConsIdle')}
                {voyageInput('doConsIdle')}
                {voyageInput('loadRate')}
                {voyageInput('dischRate')}
              </div>
            </CollapsiblePanel>

            <CollapsiblePanel title="Additional Info & Documents" defaultOpen={false} className={styles.estCard} icon={SECTION_ICONS.docs}>
              <div className={styles.docsSectionStack}>
                <Field label="More Info" className={styles.moreInfoField}>
                  <textarea
                    value={form.additInform || ''}
                    onChange={(e) => { if (!readOnly) setField('additInform', e.target.value); }}
                    readOnly={readOnly}
                    className={readOnly ? `${styles.moreInfoTextarea} ${styles.inputReadonly}` : styles.moreInfoTextarea}
                    rows={4}
                  />
                </Field>
                <div className={styles.viewModeAllow}>
                  <AttachmentDropzone
                    readOnly
                    files={[]}
                    existing={(detail?.attachments || []).map((item) => ({
                      ...item,
                      url: item.url || attachmentUrl(item.file),
                    }))}
                  />
                </div>
              </div>
            </CollapsiblePanel>
          </div>

          <aside className={styles.estRhs}>
            {tcResultsPanels(results).map((panel) => (
              <CollapsiblePanel key={panel.title} title={panel.title} defaultOpen className={styles.resultsBlock}>
                <div className={styles.resultsBody}>
                  {panel.rows.map((row) => (
                    <div
                      key={row.label}
                      className={`${styles.resRow} ${row.accent === 'blue' ? styles.resRowAccent : ''} ${row.accent === 'orange' ? styles.resRowAccentOrange : ''}`.trim()}
                    >
                      <span className={styles.resRowLabel}>{row.label}</span>
                      <span className={styles.resRowVal}>{row.value}</span>
                    </div>
                  ))}
                </div>
              </CollapsiblePanel>
            ))}
          </aside>
        </div>

        <WorksheetActionFooter className={styles.worksheetFooterBleed}>
          {viewOnly || sheetClosed ? null : (
            <Button type="button" variant="saveOutline" label="Save" disabled={saving} onClick={() => handleSubmit(0)} />
          )}
          {!viewOnly && sheetClosed ? (
            <Button
              type="button"
              variant="saveOutline"
              label="Re-Open Worksheet"
              disabled={saving}
              onClick={() => handleSubmit(0)}
            />
          ) : null}
          {viewOnly || sheetClosed ? null : (
            <Button type="button" variant="submit" label="Submit" disabled={saving} onClick={() => handleSubmit(1)} />
          )}
          <Button variant="saveOutline" icon="chevron-left" label="Back" href={listHref} ariaLabel="Back" disabled={saving} />
        </WorksheetActionFooter>
      </form>

      {vpModalOpen && typeof document !== 'undefined'
        ? createPortal(
          <div
            className={styles.modalBackdrop}
            role="dialog"
            aria-modal="true"
            aria-labelledby="vp-modal-title"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setVpModalOpen(false);
            }}
          >
            <div className={styles.vpModal}>
              <div className={styles.thdHead}>
                <div className={styles.thdTitleWrap}>
                  <div className={styles.thdTitleIco} aria-hidden="true">{SECTION_ICONS.vessel}</div>
                  <div>
                    <div id="vp-modal-title" className={styles.thdTitle}>
                      {`Full Vessel Particulars - (${(vpData?.vessel?.name || detail?.vesselName || 'VESSEL').toUpperCase()})`}
                    </div>
                    <div className={styles.thdSubtitle}>Same record as Operated Vessels</div>
                  </div>
                </div>
                <button
                  type="button"
                  className={styles.thdClose}
                  title="Close"
                  onClick={() => setVpModalOpen(false)}
                  aria-label="Close"
                >
                  <XIcon />
                </button>
              </div>
              <div className={styles.vpModalBody}>
                {vpLoading ? <LoadingOverlay active label="Loading vessel particulars…" /> : null}
                {vpError ? <div className={styles.error}>{vpError}</div> : null}
                {!vpLoading && vpData ? (
                  // Read-only here: certificates are uploaded from the vessel's own page, not from a worksheet.
                  <VesselParticularsReadonlyContent data={vpData} vesselId={vesselId} />
                ) : null}
                {!vpLoading && !vpError && !vpData ? (
                  <div className={styles.thdSubtitle}>No vessel particulars available.</div>
                ) : null}
              </div>
              <div className={styles.thdFooter}>
                <button type="button" className={styles.thdCloseBtn} onClick={() => setVpModalOpen(false)}>Close</button>
              </div>
            </div>
          </div>,
          document.body,
        )
        : null}

      <TcInHireRecapModal
        open={tcInOpen}
        value={form.tcInExpenses}
        detail={tcInDetail}
        lookups={tcInLookups}
        readOnly={readOnly}
        onClose={() => setTcInOpen(false)}
        onApply={(next) => {
          if (readOnly) return;
          // TC In hire entered on a TC Out sheet makes this sheet TC In/TC Out, so its Final Hire-age counts and
          // the save keeps the TC In rows (Bainbridge saves them on any sheet). Other sheets and the recap keep theirs.
          setForm((prev) => ({
            ...prev,
            tcInExpenses: next,
            contractType: shouldIncludeTcInInPayload(next) ? 'tcinout' : prev.contractType,
          }));
          setTcInOpen(false);
        }}
      />
    </div>
  );
}
