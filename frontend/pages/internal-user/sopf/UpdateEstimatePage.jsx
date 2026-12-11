import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { LoadingOverlay, useAlert, useConfirm } from '@bainbridge/shared-ui';
import { appPath } from '@bainbridge/shared-routing';
import {
  checkVoyageNoExists,
  fetchEstimateDetail,
  fetchEstimateLookups,
  fetchEstimateVcIn,
  fetchPeriodPrefill,
  fetchVesselEstimatePrefill,
  updateEstimateDetail,
} from '../../../services/estimateDetail.js';
import EstimateDetailSections from './EstimateDetailSections.jsx';
import {
  ESTIMATE_FORM_ID,
  EstimateDetailFooterActions,
  EstimateVcInHeading,
  EstimateSpotBreadcrumbSync,
} from './EstimateDetailHeaderActions.jsx';
import { applyEstimateCalculations } from './estimateCalculations.js';
import { buildEstimateSubmitPayload } from './buildEstimateSubmitPayload.js';
import { toFormState } from './estimateDetail.constants.js';
import { applyPeriodPrefillToForm, applyVesselPrefillToForm } from './estimatePrefill.js';
import { validateEstimateForm, focusEstimateValidationField } from './estimateValidation.js';
import { sanitizeFieldDecimal, sanitizeEstimatePatch, ESTIMATE_DECIMAL_FIELDS } from './estimateInputSanitize.js';
import CoaOperatorDialog from './CoaOperatorDialog.jsx';
import useCoaOperatorAssignment from './useCoaOperatorAssignment.js';
import { withCoaVoyageFields } from './coaVoyagePayload.js';
import { fetchCoa } from '../../../services/coas.js';
import styles from './UpdateEstimatePage.module.css';

const EMPTY_FORM = toFormState({});

export default function UpdateEstimatePage() {
  const navigate = useNavigate();
  const alert = useAlert();
  const confirm = useConfirm();
  const [searchParams] = useSearchParams();
  const estimateId = searchParams.get('id');
  const estimateType = searchParams.get('estimatetype') || '2';
  const businessType = searchParams.get('selBType') || estimateType;
  const variant = searchParams.get('variant') === 'vc-in' ? 'vc-in' : '';
  // Running COAs › Voyages › Edit (Legacy updatecoaestimates.php?id=&coaid=).
  const coaId = variant ? '' : (searchParams.get('coaId') || searchParams.get('coaid') || '');
  const isSpot = variant !== 'vc-in' && !coaId;
  // Ops VC Voyage Financials (updatecost_sheet_tci) returns to In Ops / Post Ops / History
  const returnToRaw = searchParams.get('returnTo') || '';
  const returnTo = (() => {
    if (!returnToRaw) return '';
    try {
      const decoded = decodeURIComponent(returnToRaw);
      if (decoded.startsWith('/internal-user/')) return appPath(decoded);
    } catch {
      /* ignore bad returnTo */
    }
    return '';
  })();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [detail, setDetail] = useState(null);
  const [sheetId, setSheetId] = useState(estimateId);
  const [form, setForm] = useState(EMPTY_FORM);
  // Only voyages not yet sent to Ops get Submit / Send to Ops (Legacy shows View for sent ones).
  const isCoaDraft = Boolean(coaId) && Boolean(detail) && !detail.comid;
  const [coaChip, setCoaChip] = useState({ id: '', no: '' });

  // Same COA ID / COA No chips as the Add page.
  useEffect(() => {
    if (!coaId) return undefined;
    let cancelled = false;
    fetchCoa(coaId)
      .then((coa) => {
        if (cancelled) return;
        // A cancelled COA is read-only: its draft voyages open in View (Add is disabled too).
        if (Number(coa?.status) === 2) {
          navigate(appPath(`/internal-user/sopf/viewestimate?${searchParams}`), { replace: true });
          return;
        }
        setCoaChip({ id: coa?.coaIdentity || '', no: coa?.coaNo || '' });
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [coaId, navigate, searchParams]);
  const [lookups, setLookups] = useState({
    cargos: [],
    bunkerGrades: [],
    ownerCosts: [],
    owners: [],
    complianceFactors: {},
    complianceYear: new Date().getFullYear(),
  });

  const mainEstimateHref = (() => {
    const params = new URLSearchParams(searchParams);
    params.delete('variant');
    return appPath(`/internal-user/sopf/updateestimate?${params}`);
  })();
  const listHref = variant === 'vc-in'
    ? mainEstimateHref
    : (returnTo || appPath(
      `/internal-user/sopf/estimate_list?selBType=${businessType}&estimatetype=${estimateType}`,
    ));

  const loadDetail = useCallback(async () => {
    if (!estimateId) {
      setError('Missing estimate id.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError('');
    try {
      let loadId = estimateId;
      if (variant === 'vc-in') {
        const resolved = await fetchEstimateVcIn(estimateId);
        loadId = String(resolved.fcaId || estimateId);
      }
      setSheetId(loadId);
      const [data, lookupData] = await Promise.all([
        fetchEstimateDetail(loadId, { variant }),
        fetchEstimateLookups(estimateType),
      ]);
      // A COA voyage already sent to Ops is read-only (Legacy coa_list.php links it to viewcoaestimates.php).
      if (coaId && data?.comid) {
        navigate(appPath(`/internal-user/sopf/viewestimate?${searchParams}`), { replace: true });
        return;
      }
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
      setForm(applyEstimateCalculations(toFormState(data), nextLookups));
    } catch (err) {
      setError(err.message || 'Failed to load estimate.');
    } finally {
      setLoading(false);
    }
  }, [estimateId, estimateType, variant, coaId, navigate, searchParams]);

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
        draft: '',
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

  // COA draft: "Submit" saves only; "Send to Ops" saves and sends with the operator.
  const saveEstimate = async ({ sendToOps = false, operatorId = '' } = {}) => {
    if (!estimateId) return;
    setError('');

    const validationError = validateEstimateForm(form);
    if (validationError) {
      await alert({ title: 'Missing Information', message: validationError.message, confirmLabel: 'OK' });
      focusEstimateValidationField(validationError.fieldId);
      return;
    }

    try {
      if (variant !== 'vc-in') {
        const voyageExists = await checkVoyageNoExists(form.voyageNo, {
          excludeId: estimateId,
          estimateNo: form.estimateNo || 1,
          allowSameVoyage: true,
        });
        if (voyageExists) {
          await alert({
            title: 'Alert',
            message: 'Voyage / estimate number combination already exists',
            confirmLabel: 'OK',
          });
          focusEstimateValidationField('voyageNo');
          return;
        }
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
      message: 'Are you sure you have checked each entry ?',
      confirmLabel: 'OK',
      cancelLabel: 'Cancel',
    });
    if (!confirmed) return;

    setSaving(true);
    try {
      const computed = applyEstimateCalculations(form, lookups);
      setForm(computed);
      const files = computed.attachmentFiles || [];
      await updateEstimateDetail(
        sheetId || estimateId,
        withCoaVoyageFields(
          buildEstimateSubmitPayload(computed, estimateType),
          { coaId: isCoaDraft ? coaId : '', sendToOps, operatorId },
        ),
        files,
        { variant },
      );
      // Clear overlay before alert — LoadingOverlay sits above the dialog and would block OK.
      setSaving(false);
      await alert({
        title: 'Success',
        message: 'Congratulations! Estimate updated successfully.',
        confirmLabel: 'OK',
      });
      const afterSaveHref = variant === 'vc-in'
        ? `${listHref}${listHref.includes('?') ? '&' : '?'}msg=0`
        : (returnTo ? `${returnTo}${returnTo.includes('?') ? '&' : '?'}msg=0` : `${listHref}&msg=0`);
      navigate(afterSaveHref, {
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

  const handleSubmit = (event) => {
    event.preventDefault();
    saveEstimate();
  };

  const operatorAssignment = useCoaOperatorAssignment(
    (operatorId) => saveEstimate({ sendToOps: true, operatorId }),
  );

  if (!estimateId) {
    return <p className={styles.error}>Missing estimate id.</p>;
  }

  return (
    <div className={`zafira-page ${styles.page}${isSpot ? ` ${styles.spotWorksheet}` : ''}`}>
      {variant === 'vc-in' ? (
        <EstimateVcInHeading
          voyageNo={form.voyageNo || detail?.voyageNo || ''}
          estimateNo={form.estimateNo || detail?.estimateNo || 1}
          vesselName={form.vesselName || detail?.vesselName || ''}
          chipHref={mainEstimateHref}
          estimateMode="edit"
        />
      ) : isSpot ? (
        <EstimateSpotBreadcrumbSync mode="edit" fixtureTypeId={form.fixtureTypeId} />
      ) : null}
      <LoadingOverlay show={loading || saving} />

      {error ? <p className={styles.error}>{error}</p> : null}

      {!loading && detail ? (
        <form id={ESTIMATE_FORM_ID} className={isSpot ? styles.spotWorksheetForm : undefined} onSubmit={handleSubmit}>
          {coaId && (coaChip.id || coaChip.no) ? (
            <div className={styles.coaMetaRow}>
              {coaChip.id ? <span className={styles.coaChip}>{`COA ID: ${coaChip.id}`}</span> : null}
              {coaChip.no ? <span className={styles.coaChip}>{`COA No: ${coaChip.no}`}</span> : null}
            </div>
          ) : null}
          <EstimateDetailSections
            detail={detail}
            form={form}
            lookups={lookups}
            voyageExcludeId={estimateId}
            onFieldChange={updateField}
            onVesselSelect={handleVesselSelect}
            onPeriodContractChange={handlePeriodContractChange}
            onRecalc={handleRecalc}
            onApplyPatch={handleApplyPatch}
            variant={variant}
          />
          <EstimateDetailFooterActions
            listHref={listHref}
            disabled={saving}
            spot={isSpot}
            coa={isCoaDraft
              ? { submitLabel: 'Submit', onAssignOperator: operatorAssignment.openDialog }
              : null}
          />
        </form>
      ) : null}
      {isCoaDraft ? <CoaOperatorDialog {...operatorAssignment.dialogProps} busy={saving} /> : null}

      {loading ? <p className={styles.loading}>Loading estimate...</p> : null}
    </div>
  );
}
