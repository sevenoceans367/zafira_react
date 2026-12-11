import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Button, HeaderFilterControls, LoadingOverlay, useAlert, useConfirm } from '@bainbridge/shared-ui';
import { groupPaymentsAppPath } from '../../../constants/combinedSoaPayablePageHeaders.js';
import {
  createGroupPayment,
  fetchGroupPaymentCostLines,
  fetchGroupPaymentLookups,
} from '../../../services/combinedSoaPayable.js';
import PageHeaderActions from '../PageHeaderActions.jsx';
import GroupPaymentHeading from './GroupPaymentHeading.jsx';
import { CostItemsCard, DocumentsCard, PaymentDetailsCard, SelectField } from './AddPaymentSections.jsx';
import { appendPaymentLines, newRequestKey, paymentFormData, todayDmy, yearOptions } from './groupPaymentForm.js';
import fi from '../ops/OpsVcFreightInvoicePage.module.css';
import s from './AddPaymentSections.module.css';

const CONTRACT_OPTIONS = [{ id: 'spot', name: 'Spot' }, { id: 'tc', name: 'TC' }];

export default function AddGroupPaymentPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const variant = searchParams.get('contractType') === 'tc' ? 'tc' : 'spot';
  const initialYear = searchParams.get('year') || '';

  return (
    <AddPaymentForm
      key={variant}
      variant={variant}
      initialYear={initialYear}
      onVariantChange={(value) => {
        const next = new URLSearchParams(searchParams);
        if (value === 'tc') next.set('contractType', value);
        else next.delete('contractType');
        setSearchParams(next, { replace: true });
      }}
    />
  );
}

function AddPaymentForm({ variant, initialYear, onVariantChange }) {
  const navigate = useNavigate();
  const alert = useAlert();
  const confirm = useConfirm();
  const isTc = variant === 'tc';
  const [lookups, setLookups] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingLines, setLoadingLines] = useState(false);
  const [saving, setSaving] = useState(false);
  const busyRef = useRef(false);
  const requestKey = useRef(newRequestKey());
  const [error, setError] = useState('');
  const [linesError, setLinesError] = useState('');
  const [lines, setLines] = useState([]);
  const [banking, setBanking] = useState([]);
  // Filters the shown bank list was loaded for, so a reload in progress never counts as 'no banks'.
  const [bankingFor, setBankingFor] = useState('');
  const [files, setFiles] = useState([]);
  // Legacy Spot Add (addcombinedpayablesoa.php:679-684) sets Payment, Exchange and invoice dates to today;
  // Legacy TC Add (addcombinedpayablesoa_tc.php) leaves them blank.
  const [defaultDate] = useState(() => (isTc ? '' : todayDmy()));
  const [form, setForm] = useState({
    vendor: '',
    year: '',
    businessType: '',
    paymentDate: defaultDate,
    exchangeCurrency: 'USD',
    exchangeDate: defaultDate,
    exchangeRate: '1',
    bankingId: '',
    remarks: '',
  });

  const { vendor, year, businessType } = form;
  const canCreate = lookups?.canCreate === true;
  const filterReady = Boolean(vendor && (isTc ? businessType : year));
  const filterKey = [variant, vendor, isTc ? businessType : year].join('|');
  const backParams = new URLSearchParams();
  if (isTc) backParams.set('contractType', 'tc');
  if (initialYear && !isTc) backParams.set('year', initialYear);
  const listPath = groupPaymentsAppPath();
  const backPath = listPath + (backParams.size ? '?' + backParams.toString() : '');

  // A vendor without bank accounts cannot be saved (Banking Details is required). As on the
  // Operational Costs Payment page, offer the vendor's master record in a new tab instead of an empty list.
  const bankingMissing = filterReady && bankingFor === filterKey && !linesError && banking.length === 0;
  const vendorId = lookups?.vendors?.find((option) => option.id === vendor)?.vendorId || '';
  const createBankingHref = bankingMissing
    ? '/internal-user/vc/masters/vendor' + (vendorId ? '?' + new URLSearchParams({ edit: vendorId, from: 'payment' }) : '')
    : '';

  const updateField = (field, value) => setForm((current) => ({ ...current, [field]: value }));
  const changeSource = (field, value) => {
    if (form[field] === value) return;
    setLines([]);
    setBanking([]);
    setBankingFor('');
    setLinesError('');
    setLoadingLines(false);
    setForm((current) => ({ ...current, [field]: value, bankingId: '' }));
  };

  useEffect(() => {
    const controller = new AbortController();
    fetchGroupPaymentLookups(variant, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        const years = yearOptions(data.years);
        const currentYear = String(new Date().getFullYear());
        const preferredYear = years.find((option) => option.id === initialYear)
          || years.find((option) => option.id === currentYear) || years[0];
        setLookups({ ...data, years });
        setForm((current) => ({ ...current, year: preferredYear?.id || '' }));
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [variant, initialYear]);

  // Rebuilt every render; the effects below list its inputs as their deps.
  const costLineFilters = {
    contractType: variant,
    selVendor: vendor,
    selYear: isTc ? '' : year,
    businessType: isTc ? businessType : '',
  };

  useEffect(() => {
    if (!canCreate || !filterReady) return undefined;
    const controller = new AbortController();
    setLoadingLines(true);
    fetchGroupPaymentCostLines(costLineFilters, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setBanking(data.banking || []);
        setBankingFor(filterKey);
        setLines((data.records || []).map((line) => ({ ...line, invoiceDate: line.invoiceDate || defaultDate, selected: false })));
      })
      .catch((err) => {
        if (!controller.signal.aborted) setLinesError(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingLines(false);
      });
    return () => controller.abort();
  }, [canCreate, filterReady, variant, vendor, isTc, year, businessType, defaultDate]);

  // Back from adding bank accounts in the other tab: reload only the bank list, keep the ticked items.
  useEffect(() => {
    if (!bankingMissing) return undefined;
    const controller = new AbortController();
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      fetchGroupPaymentCostLines(costLineFilters, controller.signal)
        .then((data) => {
          if (!controller.signal.aborted && data.banking?.length) setBanking(data.banking);
        })
        .catch(() => {});
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [bankingMissing, variant, vendor, year, businessType]);

  const handleSave = async (event) => {
    event.preventDefault();
    // Ref guard: `saving` state lags a render, so a fast double-click could otherwise POST twice.
    if (!canCreate || saving || loadingLines || busyRef.current) return;
    busyRef.current = true;
    try {
      await submit();
    } finally {
      busyRef.current = false;
    }
  };

  const submit = async () => {
    const selected = lines.filter((line) => line.selected);
    let validation = '';
    if (!vendor) validation = 'Please select a vendor.';
    else if (isTc && !businessType) validation = 'Please select a business type.';
    else if (!form.paymentDate) validation = 'Please enter Payment/SOA Date.';
    else if (!form.bankingId) validation = 'Please select Banking Details.';
    else if (!selected.length) validation = 'Please select at least one cost line.';
    else if (selected.some((line) => [line.paymentNo, line.actual, line.remarks].some((value) => !String(value ?? '').trim()))) {
      validation = 'Selected cost lines need Payment No, Actual Amount, and Remarks.';
    }
    if (validation) {
      await alert({ title: 'Required fields', message: validation, confirmLabel: 'OK' });
      return;
    }

    const approved = await confirm({
      title: 'Create group payment',
      message: 'Create this group payment with the selected cost lines?',
      confirmLabel: 'Create',
      cancelLabel: 'Cancel',
    });
    if (!approved) return;

    setSaving(true);
    setError('');
    try {
      const body = paymentFormData(form, files);
      body.set('selVendor', vendor);
      if (isTc) body.set('businessType', businessType);
      else body.set('selYear', year);
      body.set('requestKey', requestKey.current);
      appendPaymentLines(body, selected, true);
      await createGroupPayment(variant, body);

      const next = new URLSearchParams({ msg: '0' });
      if (isTc) next.set('contractType', 'tc');
      navigate(listPath + '?' + next.toString());
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  let emptyMessage = 'Select a vendor to see unpaid cost items.';
  if (loadingLines) emptyMessage = 'Loading cost items…';
  else if (linesError) emptyMessage = 'Cost items could not be loaded.';
  else if (filterReady) emptyMessage = 'No unpaid cost items for the selected vendor and filters.';
  else if (vendor && isTc) emptyMessage = 'Select a business type to see unpaid cost items.';

  return (
    <>
      <GroupPaymentHeading title={isTc ? 'Add Payment (TC)' : 'Add Payment'} icon={null} />
      <PageHeaderActions deps={[backPath, saving]}>
        <HeaderFilterControls>
          <Button variant="secondary" label="Back" to={backPath} disabled={saving} />
        </HeaderFilterControls>
      </PageHeaderActions>
      <div className={`zafira-page ${fi.page}`} aria-busy={loading || loadingLines || saving}>
        <LoadingOverlay active={loading || saving} label={saving ? 'Saving payment…' : 'Loading payment form…'} />
        {error || linesError ? <div className={fi.error} role="alert">{error || linesError}</div> : null}
        {lookups && !canCreate ? (
          <div className={fi.error} role="alert">You do not have permission to create group payments.</div>
        ) : null}
        {canCreate ? (
          <form onSubmit={handleSave} className={fi.page}>
            <PaymentDetailsCard
              form={form}
              onChange={updateField}
              currencies={lookups.currencies}
              banking={banking}
              banksDisabled={!filterReady || loadingLines}
              createBankingHref={createBankingHref}
              disabled={saving}
            >
              <SelectField id="gpVendor" label="Vendor" value={vendor} options={lookups.vendors} required disabled={saving} onChange={(value) => changeSource('vendor', value)} />
              <SelectField id="gpContract" label="Contract Type" value={variant} options={CONTRACT_OPTIONS} disabled={saving} onChange={onVariantChange} />
              {isTc ? (
                <SelectField id="gpBusinessType" label="Business Type" value={businessType} options={lookups.businessTypes} required disabled={saving} onChange={(value) => changeSource('businessType', value)} />
              ) : (
                <SelectField id="gpYear" label="Year" value={year} options={lookups.years} disabled={saving} onChange={(value) => changeSource('year', value)} />
              )}
            </PaymentDetailsCard>
            <CostItemsCard
              lines={lines}
              onChange={(key, patch) => setLines((current) => current.map((line) => line.key === key ? { ...line, ...patch } : line))}
              currency={form.exchangeCurrency}
              rate={form.exchangeRate}
              copyHelpers={!isTc}
              disabled={saving}
              emptyMessage={emptyMessage}
            />
            <DocumentsCard
              remarks={form.remarks}
              onRemarksChange={(value) => updateField('remarks', value)}
              files={files}
              onFilesChange={setFiles}
              disabled={saving}
            />
            <div className={fi.actionRow}>
              <Link to={backPath} className={s.btnCancel}>Cancel</Link>
              <Button type="submit" label="Save" disabled={saving || loadingLines} />
            </div>
          </form>
        ) : null}
      </div>
    </>
  );
}
