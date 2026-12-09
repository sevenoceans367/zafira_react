import { useEffect, useMemo, useState } from 'react';
import {
  fetchPeriodTcInDetails,
  fetchTcEstimate,
  fetchTcLookups,
} from '../../../services/tcEstimates.js';
import {
  applyPeriodTcIn,
  buildTcCalcSavePayload,
  computeTcCalcSums,
  initFromDetail,
  priceBunkerRow,
  priceHirePeriodRow,
  priceOffHireRow,
  shouldSeedTcInFromPeriod,
  updateRow,
} from './tcCalcForm.js';

/**
 * State, loading, calculations and save payload of the TC calculate form. Used by the Edit Estimate calculate
 * page (TcCalculatePage) and the TC Ops worksheet.
 *
 * initialDetail: the worksheet wrapper passes its estimate; the page remounts (key) when the sheet changes.
 * extendForm(form, estimate): optional; the worksheet view adds the fields only it edits.
 */
export function useTcCalcForm({ initialDetail = null, tcOutId = null, extendForm = null } = {}) {
  const [detail, setDetail] = useState(initialDetail);
  const [lookups, setLookups] = useState(null);
  const [form, setForm] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError('');
      try {
        const lookupData = await fetchTcLookups();
        if (cancelled) return;
        setLookups(lookupData);

        let estimate = initialDetail;
        if (!estimate) {
          if (!tcOutId) {
            throw new Error('Estimate id is required.');
          }
          estimate = await fetchTcEstimate(tcOutId);
        }
        if (cancelled) return;
        setDetail(estimate);
        let nextForm = initFromDetail(estimate);
        if (extendForm) nextForm = extendForm(nextForm, estimate);
        // Seed from period only when mode is/will be TC In/TC Out and no persisted Hire Recap.
        if (shouldSeedTcInFromPeriod(nextForm, estimate)) {
          try {
            const periodTcIn = await fetchPeriodTcInDetails(estimate.periodId);
            if (!cancelled && periodTcIn) {
              nextForm = {
                ...nextForm,
                tcInExpenses: applyPeriodTcIn(nextForm.tcInExpenses, periodTcIn),
              };
            }
          } catch {
            // Keep fixture-seeded TC In if period lookup fails.
          }
        }
        if (!cancelled) setForm(nextForm);
      } catch (err) {
        if (!cancelled) setError(err.message || 'Failed to load calculation.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
    // initialDetail is provided by Ops cost-sheet wrapper; remount via key when sheet changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- avoid reloading on new object identity
  }, [tcOutId]);

  const sums = useMemo(() => computeTcCalcSums(form, detail), [form, detail]);

  const setCalcField = (key, value) => {
    setForm((prev) => ({ ...prev, calc: { ...prev.calc, [key]: value } }));
  };

  const patchHirePeriod = (index, patch) => {
    setForm((prev) => {
      const next = updateRow(prev.hirePeriods, index, patch);
      next[index] = priceHirePeriodRow(next[index]);
      return { ...prev, hirePeriods: next };
    });
  };

  const patchBunker = (side, index, patch) => {
    const key = side === 'del' ? 'deliveryBunkers' : 'redeliveryBunkers';
    setForm((prev) => {
      const next = updateRow(prev[key], index, patch);
      next[index] = priceBunkerRow(next[index]);
      return { ...prev, [key]: next };
    });
  };

  const patchOffHire = (index, patch) => {
    setForm((prev) => {
      const next = updateRow(prev.offHires, index, patch);
      next[index] = priceOffHireRow(next[index]);
      return { ...prev, offHires: next };
    });
  };

  const buildSavePayload = () => buildTcCalcSavePayload(form, detail, sums);

  return {
    detail,
    lookups,
    form,
    setForm,
    loading,
    error,
    setError,
    ...sums,
    isTcInOut: form?.contractType === 'tcinout',
    // getVendorListNewUpdate: every active vendor of the company (the lookups' `charterers` list).
    vendorOptions: lookups?.charterers || [],
    setCalcField,
    patchHirePeriod,
    patchBunker,
    patchOffHire,
    buildSavePayload,
  };
}
