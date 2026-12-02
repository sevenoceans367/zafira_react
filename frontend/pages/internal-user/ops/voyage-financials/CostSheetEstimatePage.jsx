import React, { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, LoadingOverlay, useAlert, useConfirm } from '@bainbridge/shared-ui';
import { appPath } from '@bainbridge/shared-routing';
import {
  checkVoyageNoExists,
  fetchEstimateDetail,
  fetchEstimateLookups,
  fetchPeriodPrefill,
  fetchVesselEstimatePrefill,
  updateEstimateDetail,
} from '../../../../services/estimateDetail.js';
import EstimateDetailSections from './CostSheetDetailSections.jsx';
import { EstimateVcInHeading } from '../../sopf/EstimateDetailHeaderActions.jsx';
import { usePageHeaderHeading } from '../../PageHeaderContext.jsx';
import WorksheetActionFooter from '../../WorksheetActionFooter.jsx';
import { applyEstimateCalculations } from '../../sopf/estimateCalculations.js';
import { buildEstimateSubmitPayload } from '../../sopf/buildEstimateSubmitPayload.js';
import { toFormState } from '../../sopf/estimateDetail.constants.js';
import {
  applyHirePeriodOffHireRates,
  applyPeriodPrefillToForm,
  applyVesselPrefillToForm,
  offHireRowsHaveData,
} from '../../sopf/estimatePrefill.js';
import { validateEstimateForm, focusEstimateValidationField } from '../../sopf/estimateValidation.js';
import { sanitizeFieldDecimal, sanitizeEstimatePatch, ESTIMATE_DECIMAL_FIELDS } from '../../sopf/estimateInputSanitize.js';
import styles from './CostSheetEstimatePage.module.css';

const EMPTY_FORM = toFormState({});

function VoyageWorksheetHeading({ title }) {
  const setHeading = usePageHeaderHeading();
  useLayoutEffect(() => {
    if (!title) {
      setHeading(null);
      return undefined;
    }
    setHeading({ title });
    return undefined;
  }, [setHeading, title]);
  useEffect(() => () => setHeading(null), [setHeading]);
  return null;
}

/**
 * Ops VC Voyage Worksheet form (PHP updatecost_sheet_tci).
 * Isolated from SOPF Add/Update Estimate pages.
 */
export default function CostSheetEstimatePage({
  estimateIdProp = '',
  estimateTypeProp = '',
  returnToProp = '',
  comIdProp = '',
  costSheetIdProp = '',
  sheetNameProp = '',
  initialFinalStatus = 0,
  viewOnly = false,
  variant = '',
} = {}) {
  const navigate = useNavigate();
  const alert = useAlert();
  const confirm = useConfirm();
  const [searchParams] = useSearchParams();
  const estimateId = estimateIdProp || searchParams.get('id');
  const estimateType = estimateTypeProp
    || searchParams.get('estimatetype')
    || '2';
  const businessType = searchParams.get('selBType') || estimateType;
  // Ops VC Voyage Worksheet (updatecost_sheet_tci) returns to In Ops / Post Ops / History
  const returnToRaw = returnToProp || searchParams.get('returnTo') || '';
  const returnTo = (() => {
    if (!returnToRaw) return '';
    try {
      const decoded = returnToRaw.startsWith('/')
        ? returnToRaw
        : decodeURIComponent(returnToRaw);
      if (decoded.startsWith('/internal-user/')) return appPath(decoded);
    } catch {
      /* ignore bad returnTo */
    }
    return '';
  })();

  const isCostSheet = true;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [detail, setDetail] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [lookups, setLookups] = useState({
    cargos: [],
    bunkerGrades: [],
    ownerCosts: [],
    owners: [],
    complianceFactors: {},
    complianceYear: new Date().getFullYear(),
  });

  const listHref = returnTo || appPath(
    `/internal-user/sopf/estimate_list?selBType=${businessType}&estimatetype=${estimateType}`,
  );

  const loadDetail = useCallback(async () => {
    if (!estimateId) {
      setError('Missing estimate id.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');
    try {
      const [data, lookupData] = await Promise.all([
        fetchEstimateDetail(estimateId, { variant }),
        fetchEstimateLookups(estimateType),
      ]);
      const resolvedType = data?.estimateType || estimateType;
      const lookupsForType = String(resolvedType) === String(estimateType)
        ? lookupData
        : await fetchEstimateLookups(resolvedType);
      setDetail(data);
      const nextLookups = {
        cargos: lookupsForType.cargos ?? [],
        bunkerGrades: lookupsForType.bunkerGrades ?? [],
        ownerCosts: lookupsForType.ownerCosts ?? [],
        owners: lookupsForType.owners ?? [],
        ownBusiness: lookupsForType.ownBusiness ?? [],
        charteringTeams: lookupsForType.charteringTeams ?? [],
        charteringPics: lookupsForType.charteringPics ?? [],
        periodContracts: lookupsForType.periodContracts ?? [],
        zones: lookupsForType.zones ?? [],
        balticRoutes: lookupsForType.balticRoutes ?? [],
        fixtureBrokers: lookupsForType.fixtureBrokers ?? [],
        coaContracts: lookupsForType.coaContracts ?? [],
        complianceFactors: lookupsForType.complianceFactors ?? {},
        complianceYear: lookupsForType.complianceYear || new Date().getFullYear(),
        marketPrices: lookupsForType.marketPrices ?? {},
      };
      setLookups(nextLookups);
      // _worksheet: shared calculator runs the updatecost_sheet_tci.php rules (hire From/To,
      // Final Hire-age in Voyage Earnings, supply bunkers, laytime actuals, hire invoices).
      let nextForm = applyEstimateCalculations({ ...toFormState(data), _worksheet: true }, nextLookups);
      if (nextForm.periodId && !offHireRowsHaveData(nextForm.offHireRows)) {
        try {
          const periodData = await fetchPeriodPrefill(nextForm.periodId);
          if (periodData) {
            nextForm = applyPeriodPrefillToForm(nextForm, {
              ...periodData,
              hireRows: [],
              deliveryBunkerRows: [],
              redeliveryBunkerRows: [],
            });
          }
        } catch {
          /* Keep worksheet off-hire if period lookup fails. */
        }
      }
      setForm(applyEstimateCalculations(applyHirePeriodOffHireRates(nextForm), nextLookups));
    } catch (err) {
      setError(err.message || 'Failed to load estimate.');
    } finally {
      setLoading(false);
    }
  }, [comIdProp, estimateId, estimateType, variant]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  const updateField = useCallback((key, value) => {
    const next = ESTIMATE_DECIMAL_FIELDS.has(key)
      ? sanitizeFieldDecimal(key, value)
      : value;
    setForm((current) => ({ ...current, [key]: next }));
  }, []);

  const handleRecalc = useCallback((key, value) => {
    setForm((current) => {
      let resolved = value;
      if (
        key
        && value !== undefined
        && !Array.isArray(value)
        && typeof value !== 'object'
        && typeof value !== 'boolean'
        && ESTIMATE_DECIMAL_FIELDS.has(key)
      ) {
        resolved = sanitizeFieldDecimal(key, value);
      }
      const next = key && resolved !== undefined && !Array.isArray(resolved) && typeof resolved !== 'object'
        ? { ...current, [key]: resolved }
        : key && Array.isArray(resolved)
          ? { ...current, [key]: resolved }
          : key && typeof resolved === 'boolean'
            ? { ...current, [key]: resolved }
            : { ...current };
      return applyEstimateCalculations(next, lookups);
    });
  }, [lookups]);

  const handleApplyPatch = useCallback((patch) => {
    setForm((current) => applyEstimateCalculations(
      { ...current, ...sanitizeEstimatePatch(patch) },
      lookups,
    ));
  }, [lookups]);

  const handleVesselSelect = async (vessel) => {
    if (!vessel) {
      setForm((current) => applyEstimateCalculations({
        ...current,
        vesselImoId: '',
        vesselName: '',
        vesselType: '',
        flag: '',
        dwtSummer: '',
        dwtTropical: '',
        gnrt: '',
        nrt: '',
        loa: '',
        beam: '',
        gear: '',
        builtYear: '',
        tpc: '',
        grainCap: '',
        baleCap: '',
        loadable: '',
        bFullSpeed: '',
        bEcoSpeed1: '',
        lFullSpeed: '',
        lEcoSpeed1: '',
        bFoFullSpeed: '',
        lFoFullSpeed: '',
        bDoFullSpeed: '',
        lDoFullSpeed: '',
        pIfoFullSpeed: '',
        pWfoFullSpeed: '',
        pIdoFullSpeed: '',
        pWdoFullSpeed: '',
      }, lookups));
      return;
    }

    try {
      const prefill = await fetchVesselEstimatePrefill(vessel.id);
      if (!prefill) {
        setForm((current) => applyEstimateCalculations({
          ...current,
          vesselImoId: vessel.id,
          vesselName: vessel.vesselName || vessel.name || '',
          vesselType: String(vessel.vesselType ?? ''),
          flag: String(vessel.flag ?? ''),
          dwtSummer: vessel.dwt ? String(vessel.dwt) : '',
          gnrt: vessel.gnrt ? String(vessel.gnrt) : '',
          loa: vessel.loa ? String(vessel.loa) : '',
        }, lookups));
        return;
      }

      if (!prefill.hasCommercialParameters) {
        await alert({
          title: 'Alert',
          message: 'Please ensure commercial parameters are completed before proceeding.',
          confirmLabel: 'OK',
        });
      }

      setForm((current) => applyEstimateCalculations(
        applyVesselPrefillToForm(current, prefill, lookups),
        lookups,
      ));
    } catch (err) {
      await alert({
        title: 'Error',
        message: err.message || 'Failed to load vessel fleet details.',
        confirmLabel: 'OK',
      });
    }
  };

  const handlePeriodContractChange = async (nextPeriodId) => {
    if (!nextPeriodId) {
      setForm((current) => applyEstimateCalculations({ ...current, periodId: '' }, lookups));
      return;
    }
    try {
      const periodData = await fetchPeriodPrefill(nextPeriodId);
      let vesselPrefill = null;
      if (periodData?.vesselImoId) {
        vesselPrefill = await fetchVesselEstimatePrefill(periodData.vesselImoId);
      }
      setForm((current) => {
        let next = { ...current, periodId: nextPeriodId };
        if (periodData) next = applyPeriodPrefillToForm(next, periodData);
        if (vesselPrefill) {
          next = applyVesselPrefillToForm(next, vesselPrefill, lookups);
        }
        return applyEstimateCalculations(next, lookups);
      });
    } catch (err) {
      await alert({
        title: 'Error',
        message: err.message || 'Failed to load period contract.',
        confirmLabel: 'OK',
      });
    }
  };

  const handleSubmit = async (event, finalStatusOverride = null) => {
    if (event?.preventDefault) event.preventDefault();
    if (!estimateId) return;
    setError('');

    const sheetAlreadyClosed = isCostSheet
      && Number(detail?.finalStatus ?? initialFinalStatus) === 1;
    const finalStatus = isCostSheet
      ? (finalStatusOverride != null ? Number(finalStatusOverride) : 0)
      : null;

    // Closed sheets are read-only; only Save (reopen) is allowed.
    if (sheetAlreadyClosed && finalStatus === 1) {
      await alert({
        title: 'Alert',
        message: 'This Voyage Worksheet sheet is already closed.',
        confirmLabel: 'OK',
      });
      return;
    }

    const validationError = validateEstimateForm(form);
    if (validationError) {
      await alert({ title: 'Missing Information', message: validationError.message, confirmLabel: 'OK' });
      focusEstimateValidationField(validationError.fieldId);
      return;
    }

    try {
      const originalVoyageNo = String(detail?.voyageNo || '').trim();
      const nextVoyageNo = String(form.voyageNo || '').trim();
      const voyageChanged = nextVoyageNo !== originalVoyageNo;
      const voyageExists = voyageChanged
        ? await checkVoyageNoExists(form.voyageNo, {
          excludeId: estimateId,
          excludeComId: comIdProp || detail?.comid || '',
          estimateNo: form.estimateNo || 1,
          allowSameVoyage: true,
        })
        : false;
      if (voyageExists) {
        await alert({
          title: 'Alert',
          message: 'Voyage / estimate number combination already exists',
          confirmLabel: 'OK',
        });
        focusEstimateValidationField('voyageNo');
        return;
      }
    } catch (err) {
      await alert({
        title: 'Error',
        message: err.message || 'Failed to check voyage number.',
        confirmLabel: 'OK',
      });
      return;
    }

    const confirmed = await confirm({
      title: 'Confirmation',
      message: sheetAlreadyClosed && finalStatus === 0
        ? 'Re-open this Voyage Worksheet sheet for editing?'
        : 'Are you sure you have checked each entry ?',
      confirmLabel: 'OK',
      cancelLabel: 'Cancel',
    });
    if (!confirmed) return;

    setSaving(true);
    try {
      const computed = applyEstimateCalculations(form, lookups);
      const lockedVoyageNo = String(detail?.voyageNo || computed.voyageNo || '').trim();
      computed.voyageNo = lockedVoyageNo;
      setForm(computed);
      const files = computed.attachmentFiles || [];
      const payload = buildEstimateSubmitPayload(computed, estimateType);
      payload.voyageNo = lockedVoyageNo;
      if (finalStatus != null) {
        payload.finalStatus = finalStatus;
      }
      await updateEstimateDetail(estimateId, payload, files, { variant });
      // Clear overlay before alert — LoadingOverlay sits above the dialog and would block OK.
      setSaving(false);
      await alert({
        title: 'Success',
        message: isCostSheet
          ? (finalStatus === 1
            ? 'Voyage Worksheet submitted successfully.'
            : sheetAlreadyClosed
              ? 'Voyage Worksheet re-opened for editing.'
              : 'Voyage Worksheet saved successfully.')
          : 'Congratulations! Estimate updated successfully.',
        confirmLabel: 'OK',
      });
      navigate(returnTo ? `${returnTo}${returnTo.includes('?') ? '&' : '?'}msg=0` : `${listHref}&msg=0`, {
        replace: true,
      });
    } catch (err) {
      setSaving(false);
      const message = err.message || 'Failed to save estimate.';
      setError(message);
      await alert({
        title: 'Error',
        message,
        confirmLabel: 'OK',
      });
    } finally {
      setSaving(false);
    }
  };

  if (!estimateId) {
    return <p className={styles.error}>Missing estimate id.</p>;
  }

  const sheetClosed = isCostSheet
    && Number(detail?.finalStatus ?? initialFinalStatus) === 1;
  const locked = sheetClosed || viewOnly;
  const sheetLabel = sheetNameProp
    || (costSheetIdProp ? `Sheet ${costSheetIdProp}` : '');
  const sheetTitle = 'Voyage Worksheet';
  const voyageNo = String(form.voyageNo || detail?.voyageNo || '').trim();
  const estNo = Number(form.estimateNo || detail?.estimateNo) > 0
    ? Number(form.estimateNo || detail?.estimateNo)
    : 1;
  const titled = sheetLabel ? `${sheetTitle} — ${sheetLabel}` : sheetTitle;
  const pageHeading = viewOnly
    ? `View ${titled}`
    : sheetClosed
      ? `Closed ${titled}`
      : titled;

  // Ensure Passage & Ports SOF links see comid/page (PHP updatecost_sheet_tci).
  const sectionsDetail = detail && isCostSheet
    ? {
      ...detail,
      comid: detail.comid || comIdProp || null,
      sheetNo: detail.sheetNo || costSheetIdProp || '',
    }
    : detail;

  return (
    <div className={`zafira-page ${styles.page} ${styles.worksheetPage}`}>
      {variant === 'vc-in' ? (
        <EstimateVcInHeading
          voyageNo={voyageNo}
          estimateNo={estNo}
          vesselName={form.vesselName || detail?.vesselName || ''}
          chipHref={listHref}
        />
      ) : (
        <VoyageWorksheetHeading title={pageHeading} />
      )}
      <LoadingOverlay show={loading || saving} />

      {error ? <p className={styles.error}>{error}</p> : null}

      {!loading && detail ? (
        <form
          className={styles.worksheetForm}
          onSubmit={(event) => {
            event.preventDefault();
            // Closed sheets: Enter must not save; use Save to reopen.
            if (locked) return;
            handleSubmit(event, isCostSheet ? 0 : null);
          }}
        >
          <EstimateDetailSections
            detail={sectionsDetail}
            form={form}
            lookups={lookups}
            readOnly={locked}
            onFieldChange={updateField}
            onVesselSelect={handleVesselSelect}
            onPeriodContractChange={handlePeriodContractChange}
            onRecalc={handleRecalc}
            onApplyPatch={handleApplyPatch}
            variant={variant}
          />
          <WorksheetActionFooter className={styles.actionFooter} compactWhileScrolling={variant !== 'vc-in'}>
            {viewOnly || (isCostSheet && sheetClosed) ? null : isCostSheet ? (
              <Button
                type="button"
                variant="saveOutline"
                label="Save"
                disabled={saving}
                onClick={() => handleSubmit(null, 0)}
              />
            ) : null}
            {viewOnly ? null : isCostSheet && sheetClosed ? (
              <Button
                type="button"
                variant="saveOutline"
                label="Re-Open Worksheet"
                disabled={saving}
                onClick={() => handleSubmit(null, 0)}
              />
            ) : null}
            {viewOnly ? null : isCostSheet && !sheetClosed ? (
              <Button
                type="button"
                variant="submit"
                label="Submit"
                disabled={saving}
                onClick={() => handleSubmit(null, 1)}
              />
            ) : null}
            {viewOnly || isCostSheet ? null : (
              <Button type="submit" variant="submit" label="Submit" disabled={saving} />
            )}
            <Button
              variant="saveOutline"
              icon="chevron-left"
              label="Back"
              href={listHref}
              ariaLabel="Back"
              disabled={saving}
            />
          </WorksheetActionFooter>
        </form>
      ) : null}

      {loading ? <p className={styles.loading}>Loading estimate...</p> : null}
    </div>
  );
}
