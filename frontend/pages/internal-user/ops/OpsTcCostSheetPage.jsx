import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { LoadingOverlay } from '@bainbridge/shared-ui';
import { appPath } from '@bainbridge/shared-routing';
import { fetchOpsTcCostSheet, saveOpsTcCostSheet } from '../../../services/opsTc.js';
import { fetchTcEstimate } from '../../../services/tcEstimates.js';
import TcCalculatePage from '../tc/TcCalculatePage.jsx';
import styles from './OpsPages.module.css';

const BACK_BY_PAGE = {
  1: '/internal-user/vc/ops-tc/in-ops-glance',
  2: '/internal-user/vc/ops-tc/in-ops-glance?tab=post-ops',
  3: '/internal-user/vc/ops-tc/in-ops-glance?tab=history',
};

/** Map cost-sheet GET payload into TcCalculatePage / initFromDetail shape. */
function costSheetToDetail(data) {
  const header = data.header || {};
  const trip = (data.trips && data.trips[0]) || {};
  return {
    tcOutId: data.tcOutId || data.sourceTcOutId || '',
    fixtureType: '1',
    vesselName: header.vesselName || '',
    vesselType: header.vesselType || '',
    flag: header.flag || '',
    tcDate: header.tcDate || '',
    tcNo: header.tcNo || '',
    cpDate: header.cpDate || '',
    cpType: header.cpType || '',
    charterer: header.charterer || '',
    tripTc: header.tripTc || trip.tripTc || '',
    period: header.period || trip.period || '',
    noOfTrip: header.noOfTrip || trip.noOfTrip || '',
    periodId: header.periodId || '',
    contractType: header.contractType || '',
    hireFixPer: header.hireFixPer || trip.dailyGrossHire || '',
    addComm: header.addComm || trip.addCommPct || '',
    brokerComm: header.brokerComm || trip.brokerCommPct || '',
    exchangeRate: header.exchangeRate || trip.exchangeRate || '1',
    exchangeCurrency: trip.exchangeCurrency || 'USD',
    cveMonth: header.cveMonth || trip.cveMonth || '',
    delDate: trip.delDate || '',
    reDelDate: trip.reDelDate || '',
    calc: {
      ...trip,
      tripTc: header.tripTc || trip.tripTc || '',
      period: header.period || trip.period || '',
      noOfTrip: header.noOfTrip || trip.noOfTrip || '',
      deliveryBunkers: trip.deliveryBunkers || [],
      redeliveryBunkers: trip.redeliveryBunkers || [],
    },
    hirePeriods: trip.hirePeriods || [],
    deliveryBunkers: trip.deliveryBunkers || [],
    redeliveryBunkers: trip.redeliveryBunkers || [],
    otherIncome: trip.otherIncome || [],
    otherExpenses: trip.otherExpenses || [],
    offHires: trip.offHires || [],
    tcPeriodExtensions: trip.tcPeriodExtensions || [],
    itinerary: trip.itinerary || { from: {}, to: {} },
    itineraryExpenses: trip.itineraryExpenses || [],
    tcInExpenses: trip.tcInExpenses || null,
  };
}

/**
 * Legacy updatecost_sheet_tc.php validation: the final hire-age vendor is required on trip 1 (U:1816), and an
 * expense row with a description and an amount needs its vendor (U:1748-1778).
 */
export function worksheetVendorErrors(payload) {
  const errors = [];
  // Legacy stores '0' for "no vendor", so it does not count as a selection.
  const finalVendor = String(payload.tcInExpenses?.finalVendor ?? '').trim();
  if (payload.contractType === 'tcinout' && payload.tcInExpenses && (!finalVendor || finalVendor === '0')) {
    errors.push('Select the Final Hire-age Vendor.');
  }
  (payload.otherExpenses || []).forEach((row, index) => {
    if (row.description && row.amount && !row.vendor) errors.push(`Select the vendor for TC expense row ${index + 1}.`);
  });
  return errors;
}

export function formToCostSheetBody(payload, sheetMeta) {
  const { form, totals, detail } = payload;
  const firstTrip = (sheetMeta.trips && sheetMeta.trips[0]) || {};
  const restTrips = (sheetMeta.trips || []).slice(1);

  const tripPayload = {
    slave1Id: firstTrip.slave1Id || '',
    randomId: firstTrip.randomId || '',
    // Same calc as the estimate save: hire-currency inputs plus totals and the TC In tc* scalars
    // (tcFinalHireage, tcFinalVendor, tcCpDate, …) and the worksheet vendors.
    ...payload.calc,
    delDate: form.hirePeriods?.[0]?.delDate || form.calc?.delDate || '',
    reDelDate: form.hirePeriods?.[0]?.reDelDate || form.calc?.reDelDate || '',
    tcDays: totals.tcDays || form.hirePeriods?.[0]?.days || '',
    utilisationDays: totals.utilisationDays || '',
    hirePeriods: payload.hirePeriods || form.hirePeriods || [],
    deliveryBunkers: form.deliveryBunkers || [],
    redeliveryBunkers: form.redeliveryBunkers || [],
    offHires: form.offHires || [],
    otherIncome: form.otherIncome || [],
    otherExpenses: form.otherExpenses || [],
    itinerary: payload.itinerary,
    itineraryExpenses: payload.itineraryExpenses,
    otherIncomeTotal: String(payload.incomeTotal ?? ''),
    totalRev: totals.totalRev || '',
    totalExp: String(payload.totalExpenses ?? totals.totalExp ?? ''),
    voyageEarn: totals.voyageEarn || '',
    profitPerDay: totals.profitPerDay || '',
    bunkerDiffAmt: totals.bunkerDiffAmt || '',
    ballastBonus: form.calc?.ballastBonus || '',
    cveMonth: form.calc?.cveMonth || '',
    cve: totals.cve || '',
    addCommPct: form.calc?.addCommPct || '',
    addCommAmt: totals.addCommAmt || '',
    brokerCommPct: form.calc?.brokerCommPct || '',
    brokerCommAmt: totals.brokerCommAmt || '',
    nettHire: totals.nettHire || '',
    nettRev: totals.nettRev || '',
    lessOffHire: totals.lessOffHire || '',
    dailyGrossHire: form.calc?.dailyGrossHire || '',
    exchangeRate: form.calc?.exchangeRate || '1',
    exchangeCurrency: form.calc?.exchangeCurrency || 'USD',
    nettHireInvoice: totals.nettHireInvoice || '',
  };
  // TC-In section (cost_sheet_tc.php TC In block): only a retained Hire Recap is sent, as on the estimate.
  if (payload.tcInExpenses) tripPayload.tcInExpenses = payload.tcInExpenses;

  return {
    contractType: payload.contractType,
    header: {
      tripTc: form.calc?.tripTc || detail?.tripTc || '',
      period: form.calc?.period || detail?.period || '',
      noOfTrip: form.calc?.noOfTrip || detail?.noOfTrip || '',
      periodId: detail?.periodId || sheetMeta.header?.periodId || '',
      totalDays: totals.utilisationDays || sheetMeta.header?.totalDays || '',
      totalEarning: totals.voyageEarn || sheetMeta.header?.totalEarning || '',
      hireFixPer: detail?.hireFixPer || sheetMeta.header?.hireFixPer || '',
      addComm: form.calc?.addCommPct || '',
      brokerComm: form.calc?.brokerCommPct || '',
      exchangeRate: form.calc?.exchangeRate || '1',
      cveMonth: form.calc?.cveMonth || '',
      ilohcUsd: form.calc?.ilohcAmt ?? '',
    },
    trips: [tripPayload, ...restTrips],
    finalStatus: 0,
  };
}

/** Ops TC Financials — reuses TcCalculatePage layout (updatetcestimatecal). */
export default function OpsTcCostSheetPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const comId = searchParams.get('comid') || searchParams.get('comId') || '';
  const costSheetId = searchParams.get('cost_sheet_id') || searchParams.get('costSheetId') || '';
  const page = Number(searchParams.get('page') || 1);
  const viewOnly = searchParams.get('view') === '1';
  const backHref = appPath(BACK_BY_PAGE[page] || BACK_BY_PAGE[1]);

  const [sheetMeta, setSheetMeta] = useState(null);
  const [initialDetail, setInitialDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!comId || !costSheetId) {
        setError('COMID and cost sheet id are required.');
        setLoading(false);
        return;
      }
      setLoading(true);
      setError('');
      try {
        const sheet = await fetchOpsTcCostSheet(comId, costSheetId);
        if (cancelled) return;
        setSheetMeta(sheet);

        let detail = costSheetToDetail(sheet);
        // Prefer the full estimate payload: the sheet's own TCOUTID (edit/closed), or on create the latest
        // TCOUTID it copies. Legacy cost_sheet_tc.php renders a new sheet from that trip, TC In rows and vendors included.
        // Fail loudly: a silent fallback would show, then save, a sheet without the estimate's TC-In data.
        const loadFrom = sheet.tcOutId || sheet.sourceTcOutId;
        if (loadFrom) {
          // The worksheet saves its first trip (formToCostSheetBody), so load that trip, not the newest one.
          const estimate = await fetchTcEstimate(loadFrom, { slave1Id: sheet.trips?.[0]?.slave1Id });
          if (cancelled) return;
          if (!estimate) throw new Error('TC estimate for this cost sheet was not found.');
          detail = {
            ...estimate,
            // The worksheet edits its first trip, even when the estimate detail exposes a later trip.
            itinerary: detail.itinerary,
            itineraryExpenses: detail.itineraryExpenses,
            tripTc: sheet.header?.tripTc || estimate.tripTc,
            period: sheet.header?.period || estimate.period,
            noOfTrip: sheet.header?.noOfTrip || estimate.noOfTrip,
            periodId: sheet.header?.periodId || estimate.periodId,
          };
          // Legacy shows the master's TRIP_TC / PERIOD / NO_OF_TRIP (txtTripTC, txtPeriod, txtNoOfTrips);
          // slave1's *_EST copies hold '' / 0 because Legacy writes them from undefined variables.
          detail.calc = {
            ...(estimate.calc || {}),
            tripTc: detail.tripTc || '',
            period: detail.period || '',
            noOfTrip: detail.noOfTrip || '',
          };
        }
        if (!cancelled) setInitialDetail(detail);
      } catch (err) {
        if (!cancelled) setError(err.message || 'Failed to load TC Cost Sheet.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [comId, costSheetId]);

  const handleSave = useCallback(async (payload) => {
    if (!sheetMeta) return;
    const errors = worksheetVendorErrors(payload);
    if (errors.length) throw new Error(errors.join(' '));
    const body = formToCostSheetBody(payload, sheetMeta);
    await saveOpsTcCostSheet(comId, costSheetId, body);
    navigate(`${backHref}?msg=0`);
  }, [sheetMeta, comId, costSheetId, backHref, navigate]);

  if (loading) {
    return (
      <div className={`zafira-page ${styles.page}`}>
        <LoadingOverlay active label="Loading cost sheet…" />
      </div>
    );
  }

  if (error || !initialDetail || !sheetMeta) {
    return (
      <div className={`zafira-page ${styles.page}`}>
        <div className={styles.error}>{error || 'TC Cost Sheet not found.'}</div>
        <Link to={backHref}>Back</Link>
      </div>
    );
  }

  const mode = sheetMeta.mode || 'create';
  const readOnly = viewOnly || mode === 'closed';
  const sheetLabel = sheetMeta.sheetName || `Sheet ${costSheetId}`;
  const title = viewOnly
    ? `View TC Cost Sheet — ${sheetLabel}`
    : mode === 'closed'
    ? `Closed TC Cost Sheet — ${sheetLabel}`
    : mode === 'edit'
      ? `Update TC Cost Sheet — ${sheetLabel}`
      : `TC Cost Sheet — ${sheetLabel}`;

  return (
    <TcCalculatePage
      key={`${comId}-${costSheetId}-${sheetMeta.tcOutId || 'new'}`}
      initialDetail={initialDetail}
      overrideTcOutId={sheetMeta.tcOutId || null}
      readOnly={readOnly}
      listHref={backHref}
      pageTitle={title}
      onSave={handleSave}
      hideEditFixture
      stickyFooter
      saveLabel="Submit"
      worksheetVendors
      vendorLocks={sheetMeta.vendorLocks || null}
    />
  );
}
