import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { LoadingOverlay } from '@bainbridge/shared-ui';
import { appPath } from '@bainbridge/shared-routing';
import { fetchOpsTcCostSheet, saveOpsTcCostSheet } from '../../../services/opsTc.js';
import { fetchTcEstimate } from '../../../services/tcEstimates.js';
import TcWorksheetView from '../tc/TcWorksheetView.jsx';
import { daysOnlyExtensionRows } from '../tc/tcPeriodExtensions.js';
import { blankWorksheetDates, formToCostSheetBody, loadedWorksheetHeader } from './opsTcCostSheetBody.js';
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
    operatorId: header.operatorId ?? '',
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
 * expense row with a description and an amount needs its vendor (U:1748-1778). The Operator is required
 * (U:337).
 */
export function worksheetVendorErrors(payload) {
  const errors = [];
  // Legacy stores '0' for "no vendor", so it does not count as a selection.
  const finalVendor = String(payload.tcInExpenses?.finalVendor ?? '').trim();
  if (payload.contractType === 'tcinout' && payload.tcInExpenses && (!finalVendor || finalVendor === '0')) {
    errors.push('Select the Final Hire-age Vendor.');
  }
  const operator = String(payload.form?.operatorId ?? '').trim();
  if (payload.form && (!operator || operator === '0')) errors.push('Select the Operator.');
  (payload.otherExpenses || []).forEach((row, index) => {
    if (row.description && row.amount && !row.vendor) errors.push(`Select the vendor for TC expense row ${index + 1}.`);
  });
  return errors;
}

/**
 * Save/Submit checks: the vendors above, and no Add Period Trip Schedule row with days only. The server keeps a
 * row only with a date or a hire rate, so a days-only row would vanish on reload.
 */
export function worksheetSaveErrors(payload) {
  const rows = daysOnlyExtensionRows(payload.form?.tcPeriodExtensions);
  return [
    ...worksheetVendorErrors(payload),
    ...(rows.length ? [`Enter the delivery dates or the hire rate for ${rows.join('; ')}.`] : []),
  ];
}

/** Ops TC Financials: the TC worksheet in the SOPF Edit TC Recap layout (TcWorksheetView). */
export default function OpsTcCostSheetPage() {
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
            // The sheet GET's Date: the sheet row's own, else the TC's (a sheet row keeps the 1970 placeholder).
            tcDate: sheet.header?.tcDate || estimate.tcDate || '',
            tripTc: sheet.header?.tripTc || estimate.tripTc,
            period: sheet.header?.period || estimate.period,
            noOfTrip: sheet.header?.noOfTrip || estimate.noOfTrip,
            periodId: sheet.header?.periodId || estimate.periodId,
            // Operator: the nomination's (chartering_estimate_tc_compare.OPERATOR), from the sheet GET.
            operatorId: sheet.header?.operatorId ?? '',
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
        if (!cancelled) setInitialDetail(blankWorksheetDates(detail));
      } catch (err) {
        if (!cancelled) setError(err.message || 'Failed to load TC Cost Sheet.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [comId, costSheetId]);

  // Save { finalStatus: 0 } keeps the sheet open, Submit { finalStatus: 1 } closes it, Re-Open sends
  // { finalStatus: 0, reopen: true }. The server refuses anything but Re-Open on a closed sheet (400 message shown).
  // Header fields go only when changed against the values loaded with the sheet.
  const handleSave = useCallback(async (payload, { finalStatus = 0, reopen = false } = {}) => {
    if (!sheetMeta) return;
    const body = formToCostSheetBody(
      { ...payload, loadedHeader: loadedWorksheetHeader(initialDetail || {}) },
      sheetMeta,
      { finalStatus, reopen },
    );
    await saveOpsTcCostSheet(comId, costSheetId, body);
  }, [sheetMeta, initialDetail, comId, costSheetId]);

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
    <TcWorksheetView
      key={`${comId}-${costSheetId}-${sheetMeta.tcOutId || 'new'}`}
      initialDetail={initialDetail}
      overrideTcOutId={sheetMeta.tcOutId || null}
      readOnly={readOnly}
      sheetClosed={mode === 'closed'}
      viewOnly={viewOnly}
      sheetName={sheetLabel}
      listHref={backHref}
      pageTitle={title}
      onSave={handleSave}
      validate={worksheetSaveErrors}
      vendorLocks={sheetMeta.vendorLocks || null}
    />
  );
}
