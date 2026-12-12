import React, { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Button, LoadingOverlay, useAlert, useConfirm } from '@bainbridge/shared-ui';
import { groupPaymentsAppPath } from '../../../constants/combinedSoaPayablePageHeaders.js';
import { useFlashState } from '../../../hooks/useTimedFlash.js';
import {
  downloadGroupPaymentPdf,
  fetchGroupPayment,
  updateGroupPayment,
} from '../../../services/combinedSoaPayable.js';
import CountryMultiSelect from '../masters/port-cost-type/CountryMultiSelect.jsx';
import PageHeaderActions from '../PageHeaderActions.jsx';
import GroupPaymentHeading from './GroupPaymentHeading.jsx';
import { PaymentAttachments, PaymentDetails, PaymentLines } from './GroupPaymentFields.jsx';
import { appendPaymentLines, formDate, paymentFormData } from './groupPaymentForm.js';
import styles from './AddGroupPaymentPage.module.css';

const PAYMENT_OPTIONS = [
  ['payment_hold', 'Payment Hold'],
  ['payment_payable', 'Payment Payable'],
];

export default function GroupPaymentDetailPage() {
  const { variant, soaId } = useParams();
  return <PaymentDetail key={variant + '/' + soaId} variant={variant} soaId={soaId} />;
}

function PaymentDetail({ variant, soaId }) {
  const alert = useAlert();
  const confirm = useConfirm();
  const [record, setRecord] = useState(null);
  const [form, setForm] = useState(null);
  const [lines, setLines] = useState([]);
  const [attachments, setAttachments] = useState([]);
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);
  const [flash, setNotice] = useFlashState();
  const busyRef = useRef(false);

  const listPath = groupPaymentsAppPath() + (variant === 'tc' ? '?contractType=tc' : '');

  const updateField = (field, value) => setForm((current) => ({ ...current, [field]: value }));
  const loadRecord = (data) => {
    setRecord(data);
    setForm({
      paymentDate: formDate(data.soaDate),
      exchangeCurrency: data.exchangeCurrency ?? '',
      exchangeDate: formDate(data.exchangeDate),
      exchangeRate: String(data.exchangeRate ?? 1),
      bankingId: String(data.bankingId ?? ''),
      remarks: data.remarks ?? '',
      paymentStatus: data.paymentStatus ?? '',
      approvers: (data.approvers || []).map(String),
    });
    setLines((data.lines || []).map((line) => ({ ...line, invoiceDate: formDate(line.invoiceDate) })));
    setAttachments(data.attachments || []);
    setFiles([]);
  };

  useEffect(() => {
    if (variant !== 'spot' && variant !== 'tc') {
      setLoading(false);
      setError('Group payment trade type must be Spot or TC.');
      return undefined;
    }

    const controller = new AbortController();
    fetchGroupPayment(variant, soaId, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) loadRecord(data);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [variant, soaId]);

  const actions = record?.actions || [];
  const disabled = actions.length === 0 || saving;
  const approversEditable = actions.some((action) => Number(action.status) === 0 || Number(action.status) === 1);

  const save = async (action) => {
    // Ref guard: `saving` state lags a render, so a fast double-click could otherwise start two PUTs.
    if (disabled || busyRef.current) return;
    busyRef.current = true;
    try {
      await submit(action);
    } finally {
      busyRef.current = false;
    }
  };

  const submit = async (action) => {
    let validation = '';
    if (!form.paymentDate) validation = 'Please enter Payment/SOA Date.';
    else if (!form.bankingId) validation = 'Please select Banking Details.';
    else if (Number(action.status) === 1 && !form.approvers.length) {
      validation = 'Please select at least one Level 1 Approver.';
    } else if (!form.paymentStatus) validation = 'Please choose Payment Hold or Payment Payable.';
    if (validation) {
      await alert({ title: 'Required fields', message: validation, confirmLabel: 'OK' });
      return;
    }

    const approved = await confirm({
      title: action.label,
      message: 'Apply “' + action.label + '” to ' + record.soaNo + '?',
      confirmLabel: action.label,
      cancelLabel: 'Cancel',
    });
    if (!approved) return;

    setSaving(true);
    setError('');
    setNotice(null);
    let updated;
    try {
      const body = paymentFormData(form, files);
      body.set('status', String(action.status));
      body.set('paymentStatus', form.paymentStatus);
      body.set('approvers', JSON.stringify(form.approvers));
      body.set('keepAttachments', JSON.stringify(attachments.map(({ file }) => file)));
      appendPaymentLines(body, lines, false);

      updated = await updateGroupPayment(variant, soaId, body);
    } catch (err) {
      // Only a failed PUT is an error: nothing was saved.
      setError(err.message);
      setSaving(false);
      return;
    }

    // The save is committed. The backend answers with the full detail, or with
    // { ok, committed, soaId, variant } when its post-commit refresh failed: then re-read with GET.
    const soaNo = updated?.soaNo || record.soaNo;
    setNotice({ type: 'success', text: soaNo + ' updated successfully.' });
    try {
      loadRecord(Array.isArray(updated?.lines) && updated.soaNo ? updated : await fetchGroupPayment(variant, soaId));
    } catch (err) {
      // The page still shows the values from before the save: lock it until a fresh read succeeds,
      // so the old buttons and already-sent files cannot be submitted again.
      setFiles([]);
      setRecord((current) => ({ ...current, actions: [] }));
      setStale(true);
      setError('Saved, but the payment could not be reloaded: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  const reload = async () => {
    setSaving(true);
    try {
      loadRecord(await fetchGroupPayment(variant, soaId));
      setStale(false);
      setError('');
    } catch (err) {
      setError('The payment could not be reloaded: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  const downloadPdf = async () => {
    setDownloading(true);
    setError('');
    try {
      await downloadGroupPaymentPdf(variant, soaId, record.soaNo);
    } catch (err) {
      setError(err.message);
    } finally {
      setDownloading(false);
    }
  };

  const vendor = record?.vendor?.name || record?.vendor?.code;
  return (
    <>
      <GroupPaymentHeading title="Payment Details" soaNo={record?.soaNo} status={record?.status} statusLabel={record?.statusLabel} vendor={vendor} />
      <PageHeaderActions deps={[listPath, record?.soaNo, downloading, saving]}>
        <div className={styles.headerActions}>
          <Link to={listPath} className={styles.btnBack}>‹ Back</Link>
          {record ? (
            <Button variant="outline" icon="download" label="Generate PDF" ariaLabel="Generate PDF" onClick={downloadPdf} disabled={downloading || saving} />
          ) : null}
        </div>
      </PageHeaderActions>
      <div className={`zafira-page ${styles.page}`} aria-busy={loading || saving}>
        <LoadingOverlay active={loading || saving} label={saving ? 'Updating payment…' : 'Loading payment details…'} />
        {flash ? <div className={styles.success} role="status">{flash.text}</div> : null}
        {error ? <div className={styles.error} role="alert">{error}</div> : null}
        {stale ? (
          <div className={styles.actionRow}>
            <Button label="Reload payment" variant="outline" onClick={reload} disabled={saving} />
          </div>
        ) : null}
        {record && form ? (
          <>
            <PaymentDetails
              form={form}
              onChange={updateField}
              currencies={record.currencies || []}
              banking={record.banking || []}
              disabled={disabled}
            >
              <div className={styles.field}>
                <label htmlFor="gpDetailVendor">Vendor</label>
                <input id="gpDetailVendor" readOnly value={vendor || ''} />
              </div>
            </PaymentDetails>
            <PaymentLines
              lines={lines}
              onChange={(reqId, patch) => setLines((current) => current.map((line) => line.reqId === reqId ? { ...line, ...patch } : line))}
              currency={form.exchangeCurrency}
              rate={form.exchangeRate}
              disabled={disabled}
              emptyMessage="No voyage cost lines on this payment."
            />
            <PaymentAttachments
              remarks={form.remarks}
              onRemarksChange={(value) => updateField('remarks', value)}
              files={files}
              onFilesChange={setFiles}
              attachments={attachments}
              onAttachmentsChange={setAttachments}
              disabled={disabled}
            >
              <div className={styles.approvalFields}>
                <div className={styles.field}>
                  <label htmlFor="gpApprovers">Level 1 Approvers</label>
                  <CountryMultiSelect
                    id="gpApprovers"
                    ariaLabel="Level 1 Approvers"
                    options={record.approverOptions || []}
                    value={form.approvers}
                    onChange={(value) => updateField('approvers', value)}
                    placeholder={disabled ? 'No approvers selected' : 'Choose approvers…'}
                    searchPlaceholder="Search approvers"
                    variant="card"
                    disabled={disabled || !approversEditable}
                  />
                </div>
                <fieldset className={styles.paymentStatus}>
                  <legend>Payment Status</legend>
                  {PAYMENT_OPTIONS.map(([value, label]) => (
                    <label key={value}>
                      <input
                        type="radio"
                        name="gpPaymentStatus"
                        value={value}
                        checked={form.paymentStatus === value}
                        onChange={() => updateField('paymentStatus', value)}
                        disabled={disabled}
                      />
                      {label}
                    </label>
                  ))}
                </fieldset>
              </div>
            </PaymentAttachments>
            {actions.length ? (
              <div className={styles.actionRow}>
                {actions.map((action) => (
                  <Button
                    key={action.status}
                    label={action.label}
                    variant={action.tone}
                    onClick={() => save(action)}
                    disabled={saving}
                  />
                ))}
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </>
  );
}
