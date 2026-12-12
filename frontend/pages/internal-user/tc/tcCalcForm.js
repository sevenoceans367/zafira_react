/**
 * Pure state, calculation and save-payload helpers for the TC calculate form (Edit Estimate calculate page and
 * the TC Ops worksheet). useTcCalcForm.js wires them into React state; these functions hold no React.
 */
import {
  calcTcTotals,
  tcExtensionCalcInputs,
  daysBetween,
  mergeTcCalcForSave,
  resolveXRate,
  withMidnightTime,
} from '../../../services/tcEstimates.js';
import {
  EMPTY_TC_IN_BUNKER,
  EMPTY_TC_IN_HIRE,
  EMPTY_TC_IN_OFF,
  calcTcInFinalHireage,
  hasTcInRecapSignal,
  isRetainedTcInRecap,
  resolveLoadedTcInRecapSource,
  shouldIncludeTcInInPayload,
  TC_IN_RECAP_SOURCE,
} from './tcInRecapCalcs.js';
import { formatDaysRateAmount, resolveBunkerProductAmount } from './tcPeriodAmounts.js';
import { extensionPeriodsForSave } from './tcPeriodExtensions.js';

export const EMPTY_BUNKER = { bunkerId: '', qty: '', price: '', amount: '', bunkerDate: '' };
export const EMPTY_HIRE = { delDate: '', reDelDate: '', days: '', hireRate: '', amount: '' };
export const EMPTY_OFF = { reason: '', from: '', to: '', days: '', hireRate: '', amount: '' };
export const EMPTY_INCOME = { description: '', amount: '', vendor: '' };
export const EMPTY_EXPENSE = { expenseTypeId: '', description: '', addToTotal: true, amount: '', vendor: '' };
export const EMPTY_ITIN_EXP = { expenseType: '', description: '', amount: '', notes: '' };

/**
 * Legacy getTimeDiff (updatecost_sheet_tc.php:1983, updatetcestimatecal.php:1953) rounds days to 5 decimals,
 * and hire and off-hire amounts are rate × those days.
 */
export function legacyDays(end, start) {
  const days = daysBetween(end, start);
  return Number.isFinite(days) ? Number(days.toFixed(5)) : 0;
}

/** Off-hire Days and Amount: dated rows take the 4-decimal Days box, as PHP prices the row from it. */
export function priceOffHireRow(row) {
  let days = Number(row.days) || 0;
  const hasFrom = row.from != null && String(row.from).trim() !== '';
  const dated = Boolean(hasFrom && row.to);
  if (dated) {
    days = legacyDays(row.to, row.from);
  }
  return {
    ...row,
    days: days ? days.toFixed(4) : row.days,
    amount: formatDaysRateAmount(dated ? Number(days.toFixed(4)) : days, row.hireRate, {
      priorAmount: row.amount,
      daysRaw: days ? days.toFixed(4) : row.days,
      rateRaw: row.hireRate,
    }),
  };
}

/** Hire period row after an edit: dated rows take Legacy days, and the amount is days × rate. */
export function priceHirePeriodRow(row) {
  if (row.delDate && row.reDelDate) {
    const days = legacyDays(row.reDelDate, row.delDate);
    return {
      ...row,
      days: days ? days.toFixed(4) : '',
      amount: formatDaysRateAmount(days, row.hireRate, {
        priorAmount: row.amount,
        daysRaw: days ? days.toFixed(4) : row.days,
        rateRaw: row.hireRate,
      }),
    };
  }
  const days = Number(row.days) || 0;
  return {
    ...row,
    amount: formatDaysRateAmount(days, row.hireRate, {
      priorAmount: row.amount,
      daysRaw: row.days,
      rateRaw: row.hireRate,
    }),
  };
}

/** Bunker row after an edit: amount = qty × price. */
export function priceBunkerRow(row) {
  return {
    ...row,
    amount: resolveBunkerProductAmount(row.qty, row.price, { priorAmount: row.amount }),
  };
}

export function emptyTcIn(detail = {}, calc = {}) {
  return {
    recapSource: TC_IN_RECAP_SOURCE.SYNTHETIC,
    cpDate: calc.tcCpDate || detail.cpDate || '',
    contractRef: calc.tcCpNumber || detail.tcNo || '',
    deliveryPort: calc.tcDeliveryPort || detail.delRangePort || '',
    redeliveryPort: calc.tcRedeliveryPort || detail.reDelRange || '',
    hires: [{
      ...EMPTY_TC_IN_HIRE,
      deliveryDate: withMidnightTime(detail.delDateTime || detail.delDate),
      redeliveryDate: withMidnightTime(detail.reDelDateTime || detail.reDelDate),
      // Hire stays blank until the user enters it in Hire Recap.
      dailyHire: '',
      addCommPct: detail.addComm || '',
    }],
    deliveryBunkers: [{ ...EMPTY_TC_IN_BUNKER }],
    redeliveryBunkers: [{ ...EMPTY_TC_IN_BUNKER }],
    offHires: [{ ...EMPTY_TC_IN_OFF }],
    offHireCveMonth: calc.tcOffHireCveMonth || '',
    bunkerOnOwner: calc.tcBunkerOnOwner || '',
    ilohc: calc.tcIlohc || detail.ilohcUsd || '',
    awrpCost: calc.awrpCost || '',
    finalVendor: calc.tcFinalVendor || '',
    finalHireage: calc.tcFinalHireage || '0.00',
  };
}

/** Persisted Hire Recap only — ignore fixture-seeded deliveryDate/dailyHire defaults. */
export const hasSavedTcInHires = hasTcInRecapSignal;

export function applyPeriodTcIn(baseTcIn, periodData) {
  if (!periodData) return baseTcIn;
  const hires = (periodData.hires || []).map((row) => ({ ...EMPTY_TC_IN_HIRE, ...row }));
  const deliveryBunkers = (periodData.deliveryBunkers || []).map((row) => ({ ...EMPTY_TC_IN_BUNKER, ...row }));
  const redeliveryBunkers = (periodData.redeliveryBunkers || []).map((row) => ({ ...EMPTY_TC_IN_BUNKER, ...row }));
  const offHires = (periodData.offHires || []).map((row) => ({ ...EMPTY_TC_IN_OFF, ...row }));
  return {
    ...baseTcIn,
    recapSource: TC_IN_RECAP_SOURCE.PERIOD,
    hires: hires.length ? hires : baseTcIn.hires,
    deliveryBunkers: deliveryBunkers.length ? deliveryBunkers : baseTcIn.deliveryBunkers,
    redeliveryBunkers: redeliveryBunkers.length ? redeliveryBunkers : baseTcIn.redeliveryBunkers,
    offHires: offHires.length ? offHires : baseTcIn.offHires,
    bunkerOnOwner: periodData.bunkerOnOwner || baseTcIn.bunkerOnOwner || '',
  };
}

export function updateRow(list, index, patch) {
  const next = [...list];
  next[index] = { ...next[index], ...patch };
  return next;
}

/** Form state for an estimate (or a worksheet's estimate copy) as the calculate page edits it. */
export function initFromDetail(detail) {
  const hire = Number(detail?.hireFixPer || 0);
  const exchange = resolveXRate(detail?.exchangeRate ?? 1);
  const base = detail?.calc || {};
  const dailyGross = base.dailyGrossHire || String((hire * exchange).toFixed(2));
  const hireRate = detail?.hireFixPer || dailyGross;

  let hirePeriods = detail?.hirePeriods?.length
    ? detail.hirePeriods.map((row) => ({ ...EMPTY_HIRE, ...row }))
    : [];
  // Every saved Trip Schedule row belongs to an Add Period (Extension) block: Period 1 stays empty instead of
  // a row invented from the trip's total days at the fixture rate.
  const scheduleInExtensions = !hirePeriods.length
    && (detail?.tcPeriodExtensions || []).some((period) => (period.hirePeriods || []).length > 0);
  if (scheduleInExtensions) {
    hirePeriods = [{ ...EMPTY_HIRE }];
  } else if (!hirePeriods.length) {
    const delDate = withMidnightTime(base.delDate || detail?.delDateTime || detail?.delDate);
    const reDelDate = withMidnightTime(base.reDelDate || detail?.reDelDateTime || detail?.reDelDate);
    // Prefer date-derived days (PHP always recomputes from del/redel). Never treat fixture Period as TC days.
    const daysFromDates = delDate && reDelDate ? legacyDays(reDelDate, delDate) : 0;
    hirePeriods = [{
      ...EMPTY_HIRE,
      delDate,
      reDelDate,
      days: daysFromDates
        ? daysFromDates.toFixed(4)
        : (base.tcDays || ''),
      hireRate: String(hireRate || ''),
    }];
  } else {
    hirePeriods = hirePeriods.map((row) => {
      if (row.delDate && row.reDelDate) {
        const days = legacyDays(row.reDelDate, row.delDate);
        const amount = days * (Number(row.hireRate) || 0);
        return {
          ...row,
          days: days ? days.toFixed(4) : '0.0000',
          amount: amount.toFixed(2),
        };
      }
      return row;
    });
  }

  const deliveryBunkers = (base.deliveryBunkers?.length
    ? base.deliveryBunkers
    : detail?.deliveryBunkers?.length
      ? detail.deliveryBunkers
      : [EMPTY_BUNKER]).map((row) => ({ ...EMPTY_BUNKER, ...row }));

  const redeliveryBunkers = (base.redeliveryBunkers?.length
    ? base.redeliveryBunkers
    : detail?.redeliveryBunkers?.length
      ? detail.redeliveryBunkers
      : [EMPTY_BUNKER]).map((row) => ({ ...EMPTY_BUNKER, ...row }));

  return {
    calc: {
      tripTc: base.tripTc || detail?.tripTc || '',
      period: base.period || detail?.period || '',
      noOfTrip: base.noOfTrip || detail?.noOfTrip || '',
      cpDate: base.cpDate || detail?.cpDate || '',
      cpType: base.cpType || detail?.cpType || '',
      charterers: base.charterers || detail?.charterer || '',
      dailyGrossHire: dailyGross,
      hireFixPer: detail?.hireFixPer || '',
      exchangeCurrency: base.exchangeCurrency || detail?.exchangeCurrency || 'USD',
      exchangeRate: base.exchangeRate || detail?.exchangeRate || '1',
      addCommPct: base.addCommPct || detail?.addComm || '0',
      brokerCommPct: base.brokerCommPct || detail?.brokerComm || '0',
      ballastBonus: base.ballastBonus || '0',
      cveMonth: base.cveMonth || detail?.cveMonth || '0',
      ilohcAmt: base.ilohcAmt || detail?.ilohcUsd || '0',
      delHfoMt: base.delHfoMt || '',
      delHfoUsd: base.delHfoUsd || '',
      delMgoMt: base.delMgoMt || '',
      delMgoUsd: base.delMgoUsd || '',
      reDelHfoMt: base.reDelHfoMt || '',
      reDelHfoUsd: base.reDelHfoUsd || '',
      reDelMgoMt: base.reDelMgoMt || '',
      reDelMgoUsd: base.reDelMgoUsd || '',
      tcFinalHireage: base.tcFinalHireage || '',
      totalExp: base.totalExp || '',
      tcDeliveryPort: base.tcDeliveryPort || detail?.delRangePort || '',
      tcRedeliveryPort: base.tcRedeliveryPort || detail?.reDelRange || '',
      tcCpNumber: base.tcCpNumber || detail?.tcNo || '',
      addCommVendor: base.addCommVendor || '',
      brokerCommVendor: base.brokerCommVendor || '',
      // setVendorForNetHire (updatecost_sheet_tc.php:3064): an empty hire income vendor defaults to the
      // charterer's vendor CODE (master SEL_CHARTERER); slave1 CHARTERERS_EST holds a name, not a code.
      ttlRevVendor: base.ttlRevVendor || detail?.charterer || '',
    },
    hirePeriods,
    deliveryBunkers,
    redeliveryBunkers,
    otherIncome: detail?.otherIncome?.length
      ? detail.otherIncome.map((row) => ({ ...EMPTY_INCOME, ...row }))
      : [{ ...EMPTY_INCOME }],
    otherExpenses: detail?.otherExpenses?.length
      ? detail.otherExpenses.map((row) => ({ ...EMPTY_EXPENSE, ...row }))
      : [{ ...EMPTY_EXPENSE }],
    // Loaded rows are re-priced like an edited row, so an amount saved before the rounding fix is not kept.
    offHires: detail?.offHires?.length
      ? detail.offHires.map((row) => priceOffHireRow({ ...EMPTY_OFF, ...row }))
      : [{ ...EMPTY_OFF }],
    itinerary: {
      from: { place: '', date: '', notes: '', ...(detail?.itinerary?.from || {}) },
      to: { place: '', date: '', notes: '', ...(detail?.itinerary?.to || {}) },
    },
    itineraryExpenses: detail?.itineraryExpenses?.length
      ? detail.itineraryExpenses.map((row) => ({ ...EMPTY_ITIN_EXP, ...row }))
      : [{ ...EMPTY_ITIN_EXP }],
    contractType: detail?.contractType
      || ((detail?.periodId && String(detail.periodId) !== '0') || hasSavedTcInHires(detail?.tcInExpenses)
        ? 'tcinout'
        : 'tcout'),
    tcInExpenses: (() => {
      const seeded = emptyTcIn(detail, base);
      if (!detail?.tcInExpenses) return seeded;
      const recapSource = resolveLoadedTcInRecapSource(detail.tcInExpenses);
      const tagged = { ...detail.tcInExpenses, recapSource };
      if (!isRetainedTcInRecap(tagged)) return seeded;
      return {
        ...seeded,
        ...detail.tcInExpenses,
        hires: detail.tcInExpenses.hires?.length
          ? detail.tcInExpenses.hires.map((row) => ({ ...EMPTY_TC_IN_HIRE, ...row }))
          : [],
        deliveryBunkers: detail.tcInExpenses.deliveryBunkers?.length
          ? detail.tcInExpenses.deliveryBunkers.map((row) => ({ ...EMPTY_TC_IN_BUNKER, ...row }))
          : [{ ...EMPTY_TC_IN_BUNKER }],
        redeliveryBunkers: detail.tcInExpenses.redeliveryBunkers?.length
          ? detail.tcInExpenses.redeliveryBunkers.map((row) => ({ ...EMPTY_TC_IN_BUNKER, ...row }))
          : [{ ...EMPTY_TC_IN_BUNKER }],
        offHires: detail.tcInExpenses.offHires?.length
          ? detail.tcInExpenses.offHires.map((row) => ({ ...EMPTY_TC_IN_OFF, ...row }))
          : [{ ...EMPTY_TC_IN_OFF }],
        recapSource,
      };
    })(),
  };
}

/** Seed TC In from the linked period contract only for TC In/TC Out without a persisted Hire Recap. */
export function shouldSeedTcInFromPeriod(form, estimate) {
  return form?.contractType === 'tcinout'
    && Boolean(estimate?.periodId)
    && String(estimate.periodId) !== '0'
    && !hasSavedTcInHires(estimate.tcInExpenses);
}

/** Legacy: all otherIncome is revenue; never route Owner-labelled rows into expenses. */
export function sumOtherIncome(rows = []) {
  return (rows || []).reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
}

/** TC Expense rows ticked "Add to TTL". */
export function sumAddToTotalExpenses(rows = []) {
  return (rows || [])
    .filter((row) => row.addToTotal === true)
    .reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
}

/** Final Hire-age of an active TC In recap; 0 for TC Out or a synthetic/phantom shell. */
export function resolveTcInFinalHireage(contractType, tcInExpenses) {
  if (contractType !== 'tcinout') return 0;
  // Synthetic / phantom shells must not invent Final Hireage expense.
  if (!shouldIncludeTcInInPayload(tcInExpenses)) return 0;
  const resolved = calcTcInFinalHireage(tcInExpenses);
  const live = Number(resolved.finalHireage);
  return Number.isFinite(live) ? live : 0;
}

/** Every figure the calculate form derives from its state. */
export function computeTcCalcSums(form, detail) {
  if (!form) {
    return {
      incomeTotal: 0,
      expenseTotal: 0,
      tcInFinalHireage: 0,
      totalExpenses: 0,
      itineraryExpenseTotal: 0,
      totals: {},
    };
  }
  const incomeTotal = sumOtherIncome(form.otherIncome);
  const expenseTotal = sumAddToTotalExpenses(form.otherExpenses);
  const tcInFinalHireage = resolveTcInFinalHireage(form.contractType, form.tcInExpenses);
  // Always otherExpenses(+owner income) + active TC In hireage — never reuse stale TOTAL_EXP_EST.
  const totalExpenses = expenseTotal + tcInFinalHireage;
  const itineraryExpenseTotal = (form.itineraryExpenses || [])
    .reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
  const totals = calcTcTotals({
    ...form.calc,
    exchangeRate: form.calc?.exchangeRate ?? 1,
    hirePeriods: form.hirePeriods,
    deliveryBunkers: form.deliveryBunkers,
    redeliveryBunkers: form.redeliveryBunkers,
    offHires: form.offHires,
    // The worksheet edits Add Period (Extension) blocks on the form; the calculate page counts the loaded ones.
    extensionPeriods: Array.isArray(form.tcPeriodExtensions)
      ? tcExtensionCalcInputs(extensionPeriodsForSave(form.tcPeriodExtensions))
      : tcExtensionCalcInputs(detail?.tcPeriodExtensions),
    otherIncome: incomeTotal,
    totalExp: totalExpenses,
  });
  return { incomeTotal, expenseTotal, tcInFinalHireage, totalExpenses, itineraryExpenseTotal, totals };
}

/** The calculate form's save payload (sent to the estimate save, or mapped by the worksheet wrapper). */
export function buildTcCalcSavePayload(form, detail, sums) {
  const { totals, incomeTotal, totalExpenses, tcInFinalHireage } = sums;
  const first = form.hirePeriods[0] || {};
  const includeTcIn = shouldIncludeTcInInPayload(form.tcInExpenses);
  const payload = {
    contractType: form.contractType || 'tcout',
    calc: {
      ...mergeTcCalcForSave(form.calc, totals),
      delDate: first.delDate || '',
      reDelDate: first.reDelDate || '',
      otherIncome: String(incomeTotal),
      totalExp: String(totalExpenses),
      deliveryBunkers: form.deliveryBunkers,
      redeliveryBunkers: form.redeliveryBunkers,
      hirePeriods: totals.hirePeriods || form.hirePeriods,
      tcCpDate: includeTcIn ? (form.tcInExpenses?.cpDate || '') : '',
      tcCpNumber: includeTcIn
        ? (form.tcInExpenses?.contractRef || form.calc.tcCpNumber || '')
        : (form.calc.tcCpNumber || ''),
      tcDeliveryPort: includeTcIn
        ? (form.tcInExpenses?.deliveryPort || form.calc.tcDeliveryPort || '')
        : (form.calc.tcDeliveryPort || ''),
      tcRedeliveryPort: includeTcIn
        ? (form.tcInExpenses?.redeliveryPort || form.calc.tcRedeliveryPort || '')
        : (form.calc.tcRedeliveryPort || ''),
      tcFinalHireage: String(Number(tcInFinalHireage || 0).toFixed(2)),
      tcFinalVendor: includeTcIn ? (form.tcInExpenses?.finalVendor || '') : '',
      tcOffHireCveMonth: includeTcIn ? (form.tcInExpenses?.offHireCveMonth || '') : '',
      tcOffHireCveAmt: includeTcIn ? (form.tcInExpenses?.offHireCveAmt || '') : '',
      tcBunkerOnOwner: includeTcIn ? (form.tcInExpenses?.bunkerOnOwner || '') : '',
      tcLessOffHire: includeTcIn ? (form.tcInExpenses?.lessOffHire || '') : '',
      tcIlohc: includeTcIn ? (form.tcInExpenses?.ilohc || '') : '',
      awrpCost: includeTcIn ? (form.tcInExpenses?.awrpCost || '') : '',
    },
    hirePeriods: totals.hirePeriods || form.hirePeriods,
    otherIncome: form.otherIncome,
    otherExpenses: form.otherExpenses,
    offHires: form.offHires,
    itinerary: form.itinerary,
    itineraryExpenses: form.itineraryExpenses,
    deliveryBunkers: form.deliveryBunkers,
    redeliveryBunkers: form.redeliveryBunkers,
    totals,
    incomeTotal,
    totalExpenses,
    tcInFinalHireage,
    form,
    detail,
  };
  if (Array.isArray(form.tcPeriodExtensions)) {
    // Worksheet only: Add Period (Extension) blocks in the TC Recap save shape (TC_PERIOD_EXT_JSON).
    payload.tcPeriodExtensions = extensionPeriodsForSave(form.tcPeriodExtensions);
  }
  if (includeTcIn) {
    // Send the hire rows as the page computed them for Final Hire-age: the server sums their nett hire-age
    // and CVE, so older stored components would save a figure the user did not see. Off-hire rows stay as
    // entered (the server recomputes them, and a computed '0.00' would save an empty row).
    const computed = calcTcInFinalHireage(form.tcInExpenses);
    payload.tcInExpenses = {
      ...form.tcInExpenses,
      hires: computed.hires,
      recapProvenance: form.tcInExpenses.recapProvenance === 'edited'
        || form.tcInExpenses.recapSource === TC_IN_RECAP_SOURCE.SNAPSHOT
        ? 'edited'
        : (form.tcInExpenses.recapProvenance || form.tcInExpenses.recapSource),
    };
  }
  return payload;
}
