import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AttachmentDropzone,
  Button,
  CardSelect,
  DmyDateInput,
  Field,
  LoadingOverlay,
  RowDelButton,
  TableScrollCue,
  useAlert,
  useConfirm,
} from '@bainbridge/shared-ui';
import { appPath, attachmentUrl } from '@bainbridge/shared-routing';
import { formatAmount, isNegativeAmount } from '../../../utils/amountFormat.js';
import {
  deleteTcPaymentAdvice,
  downloadTcPaymentAdvicePdf,
  fetchTcPaymentAdviceForm,
  reopenTcPaymentAdvice,
  saveTcPaymentAdvice,
  saveTcPaymentAdvicePaid,
} from '../../../services/tcPaymentAdvice.js';
import CountryMultiSelect from '../masters/port-cost-type/CountryMultiSelect.jsx';
import SavedAttachmentLinks, { savedAttachments } from './SavedAttachmentLinks.jsx';
import VoyageOpsHeading from './VoyageOpsHeading.jsx';
import { LineSection, PaymentStatusSwitch, RouteChips, useStickySummary } from './tcFinanceUi.jsx';
// Dialogs keep the Other Invoice dialog classes; the page uses the Spot Freight Invoice / Request Port Cost pieces.
import base from './OpsVcOtherInvoicePage.module.css';
import fi from './OpsVcFreightInvoicePage.module.css';
import rpc from './OpsVcRequestPortCostPage.module.css';
import tc from './OpsTcFinanceForms.module.css';
import own from './OpsTcPaymentAdvicePage.module.css';

const negClass = (value) => (isNegativeAmount(value) ? tc.negative : '');

const uid = () => `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
const emptyLine = () => ({ id: uid(), orcId: '', description: '', amount: '' });
const emptyAdj = () => ({ id: uid(), orcId: '', fixtureNo: '', vessel: '', description: '', amount: '' });

const STATUS_TEXT = {
  0: 'Draft',
  1: 'Awaiting Level 1 approval',
  2: 'Sent back for review',
  3: 'Awaiting Level 2 approval',
  4: 'Sent back to Level 1',
};

function num(value) {
  const n = Number(String(value ?? '').replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : 0;
}

function text(value) {
  return value == null ? '' : String(value).trim();
}

function rowsOf(rows, factory) {
  if (!Array.isArray(rows) || !rows.length) return [factory()];
  return rows.map((row) => ({
    ...factory(),
    orcId: text(row.orcId),
    fixtureNo: text(row.fixtureNo),
    vessel: text(row.vessel),
    description: text(row.description),
    amount: row.amount == null || row.amount === '' ? '' : String(row.amount),
  }));
}

const isBlankRow = (row) => !text(row.description) && !text(row.amount);

function focusField(fieldId) {
  if (typeof document === 'undefined' || !fieldId) return;
  const el = document.getElementById(fieldId) || document.querySelector(`[data-field="${fieldId}"]`);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const target = el.matches?.('input,textarea,select,button') ? el : el.querySelector?.('input,textarea,select,button');
  window.setTimeout(() => target?.focus?.({ preventScroll: true }), 150);
}

function Req({ children }) {
  return <>{children} <span className={fi.req}>*</span></>;
}

function SelectField({ id, label, value, options, onChange, required = false, placeholder = 'Select' }) {
  return (
    <Field id={id} label={required ? <Req>{label}</Req> : label} className={fi.field}>
      <div className={fi.cardSelect} data-field={id}>
        <CardSelect
          id={id}
          value={value || ''}
          options={[{ value: '', label: placeholder }, ...options]}
          placeholder={placeholder}
          ariaLabel={label}
          align="start"
          onChange={onChange}
        />
      </div>
    </Field>
  );
}

function TextField({ id, label, value, onChange, required = false, decimal = false }) {
  return (
    <Field id={id} label={required ? <Req>{label}</Req> : label} className={fi.field}>
      <input
        id={id}
        className={fi.input}
        inputMode={decimal ? 'decimal' : undefined}
        value={value || ''}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  );
}

function ReadOnlyField({ id, label, value }) {
  return (
    <Field id={id} label={label} className={fi.field}>
      <input id={id} className={fi.input} readOnly value={value || ''} />
    </Field>
  );
}

function Card({ num: n, title, children }) {
  return (
    <section className={fi.card}>
      <div className={fi.cardHead}>
        <div className={fi.cardTitleRow}>
          <span className={fi.cardNum}>{n}</span>
          <div className={fi.cardTitle}>{title}</div>
        </div>
      </div>
      {children}
    </section>
  );
}

/** Amount with a muted currency code, as in the Request Port Cost Outstanding card. */
function Usd({ value }) {
  return (
    <span className={`${rpc.icV} ${negClass(value)}`}>
      {formatAmount(num(value))}
      {' '}<span className={rpc.curCode}>USD</span>
    </span>
  );
}

const ICONS = {
  doc: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" />
      <path d="M14 3v6h6" />
      <path d="M8 13h8M8 17h5" />
    </svg>
  ),
  route: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="6" cy="18" r="2.5" />
      <circle cx="18" cy="6" r="2.5" />
      <path d="M8.5 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5" />
    </svg>
  ),
  money: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 2v20" />
      <path d="M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
    </svg>
  ),
};

/** Payment Actioned: paid entry (O:26489). Hold advices only show the hold notice. */
function PaidModal({ payment, onClose, onSubmit }) {
  const paid = payment.paid;
  const [amount, setAmount] = useState(paid.amount);
  const [amountEx, setAmountEx] = useState(paid.amountEx);
  const [date, setDate] = useState(paid.date);
  const [remarks, setRemarks] = useState(paid.remarks);
  const [files, setFiles] = useState([]);
  // Saved attachments as links with a remove cross (O:26612-26631, Del_Upload1).
  const [kept, setKept] = useState(() => {
    const names = text(paid.attachmentsName).split(',');
    return text(paid.attachments).split(',').map((f, i) => ({ file: f.trim(), name: text(names[i]) || f.trim() })).filter((a) => a.file);
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event) => {
    event.preventDefault();
    if (!text(amount) || !text(date) || !text(remarks)) {
      setError('Amount Paid(USD), Date and Remarks are required.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSubmit({
        amount,
        amountEx,
        paymentDate: date,
        remarks,
        files,
        keptFiles: kept.map((a) => a.file).join(','),
        keptNames: kept.map((a) => a.name).join(','),
      });
    } catch (err) {
      setError(err.message || 'Failed to save the payment details.');
      setSaving(false);
    }
  };

  return (
    <div className={base.modalBackdrop} role="presentation" onClick={onClose}>
      <div className={base.modal} role="dialog" aria-modal="true" aria-label="Payment Actioned" onClick={(e) => e.stopPropagation()}>
        <h4 className={base.modalTitle}>Payment Actioned: {payment.paymentNo}</h4>
        {paid.hold ? (
          <div className={own.holdGlow}>Payment Hold</div>
        ) : (
          <form onSubmit={submit}>
            {error ? <div className={base.modalError}>{error}</div> : null}
            <div className={base.modalField}>
              <label htmlFor="tpaAmountToPay">Amount To Pay</label>
              <input id="tpaAmountToPay" readOnly value={formatAmount(paid.amountToPay)} />
            </div>
            <div className={base.modalField}>
              <label htmlFor="tpaPaidDate">Date</label>
              <DmyDateInput id="tpaPaidDate" value={date} onChange={setDate} disabled={!paid.canEdit} />
            </div>
            <div className={base.modalField}>
              <label htmlFor="tpaPaidRemarks">Remarks</label>
              <textarea id="tpaPaidRemarks" rows={3} value={remarks} readOnly={!paid.canEdit} onChange={(e) => setRemarks(e.target.value)} />
            </div>
            <div className={base.modalField}>
              <label htmlFor="tpaPaidAmount">Amount Paid(USD)</label>
              <input
                id="tpaPaidAmount"
                inputMode="decimal"
                value={amount}
                readOnly={!paid.canEdit}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            {paid.showAmountEx ? (
              <div className={base.modalField}>
                <label htmlFor="tpaPaidAmountEx">Amount Paid({paid.currency})</label>
                <input
                  id="tpaPaidAmountEx"
                  inputMode="decimal"
                  value={amountEx}
                  readOnly={!paid.canEdit}
                  onChange={(e) => setAmountEx(e.target.value)}
                />
              </div>
            ) : null}
            <div className={base.modalField}>
              <label htmlFor="tpaPaidFiles">Attachments</label>
              {kept.map((a, i) => (
                <div key={`${a.file}-${i}`} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <a href={attachmentUrl(a.file)} target="_blank" rel="noreferrer">{a.name}</a>
                  {paid.canEdit ? (
                    <RowDelButton onClick={() => setKept((list) => list.filter((_, j) => j !== i))} aria-label={`Remove attachment ${a.name}`} />
                  ) : null}
                </div>
              ))}
              {paid.canEdit ? (
                <input id="tpaPaidFiles" type="file" multiple onChange={(e) => setFiles(Array.from(e.target.files || []))} />
              ) : null}
            </div>
            <div className={base.modalActions}>
              <Button type="button" variant="outline" label="Close" onClick={onClose} />
              {paid.canEdit ? <Button type="submit" variant="primary" label={saving ? 'Saving...' : 'Submit'} disabled={saving} /> : null}
            </div>
          </form>
        )}
        {paid.hold ? (
          <div className={base.modalActions}>
            <Button type="button" variant="outline" label="Close" onClick={onClose} />
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Read-only view of a request_mastertc payment (O:3653). */
function RequestViewModal({ request, onClose }) {
  return (
    <div className={base.modalBackdrop} role="presentation" onClick={onClose}>
      <div className={base.modal} role="dialog" aria-modal="true" aria-label="Payment Actioned" onClick={(e) => e.stopPropagation()}>
        <h4 className={base.modalTitle}>Payment Actioned: {request.paymentNo}</h4>
        {/* Legacy getPaidAmtForReqTcMaster (options.php:3664): a held request shows only the notice. */}
        {request.hold ? <div className={own.holdGlow}>Payment Hold</div> : (
        <>
        <div className={base.modalField}><label>Amount</label><input readOnly value={formatAmount(request.netAmt)} /></div>
        <div className={base.modalField}><label>Date</label><input readOnly value={request.pDate} /></div>
        <div className={base.modalField}><label>Remarks</label><textarea readOnly rows={3} value={request.pRemarks} /></div>
        <div className={base.modalField}>
          <label>Payment Paid</label>
          <input readOnly value={request.pAmt == null ? '' : formatAmount(request.pAmt)} />
        </div>
        {request.attachmentsName ? <p className={base.muted}>{request.attachmentsName}</p> : null}
        </>
        )}
        <div className={base.modalActions}><Button type="button" variant="outline" label="Close" onClick={onClose} /></div>
      </div>
    </div>
  );
}

/**
 * React port of Legacy internal-user/dryout/payment_otherstc.php (TC Payment Advice).
 * Hire Income Payment, Brokers Commission, Owner side Broker and Other Payment share this form.
 */
export default function OpsTcPaymentAdvicePage() {
  const alert = useAlert();
  const confirm = useConfirm();
  const [searchParams] = useSearchParams();

  const comId = searchParams.get('comid') || '';
  const page = searchParams.get('page') || '1';
  const randomId = searchParams.get('randomid') || '';
  const vendor = searchParams.get('vendor') || '';
  const amountParam = searchParams.get('amount') || '';
  const desc = searchParams.get('desc') || '';
  const invType = searchParams.get('invtype') || searchParams.get('invType') || '';
  const descId = searchParams.get('descId') || '';

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [ctx, setCtx] = useState(null);
  const [form, setForm] = useState({});
  const [paymentId, setPaymentId] = useState('');
  const [status, setStatus] = useState(null);
  const [addRows, setAddRows] = useState([emptyLine()]);
  const [subRows, setSubRows] = useState([emptyLine()]);
  const [adjAddRows, setAdjAddRows] = useState([emptyAdj()]);
  const [adjSubRows, setAdjSubRows] = useState([emptyAdj()]);
  const [files, setFiles] = useState([]);
  const [keptFiles, setKeptFiles] = useState([]);
  const [paidModal, setPaidModal] = useState(null);
  const [requestModal, setRequestModal] = useState(null);
  const [reloadToken, setReloadToken] = useState(0);

  const backHref = appPath(`/internal-user/vc/ops-tc/payment-grid?${new URLSearchParams({ comid: comId, page }).toString()}`);

  const applyContext = useCallback((data) => {
    setCtx(data);
    const cur = data.current;
    setForm({
      shipOwner: cur?.shipOwner || '',
      paymentType: cur?.paymentType || '',
      atten: cur?.atten || '',
      poNo: cur?.poNo || '',
      poDate: cur?.poDate || '',
      incomInvoiceNo: cur?.incomInvoiceNo || '',
      incomInvoiceDate: cur?.incomInvoiceDate || '',
      invoicedAmt: cur?.invoicedAmt || '',
      exchangeRate: cur?.exchangeRate || '',
      exchangeCurrency: cur?.exchangeCurrency || '',
      paymentTerms: cur?.paymentTerms || '',
      description: cur?.description || '',
      accountLedger: cur?.accountLedger || '',
      vendorBankId: cur?.vendorBankId || '',
      companyBankId: cur?.companyBankId || '',
      paymentStatus: cur?.paymentStatus || '',
      selApprovers: cur?.selApprovers || [],
    });
    setPaymentId(cur?.paymentId || '');
    setStatus(cur ? cur.status : null);
    const kept = text(cur?.upload).split(',').map((f) => f.trim()).filter(Boolean);
    const names = text(cur?.uploadName).split(',').map((n) => n.trim());
    setKeptFiles(kept.map((file, index) => ({ file, name: names[index] || file })));
    setFiles([]);
    setAddRows(rowsOf(cur?.addRows, emptyLine));
    setSubRows(rowsOf(cur?.subRows, emptyLine));
    setAdjAddRows(rowsOf(cur?.adjAddRows, emptyAdj));
    setAdjSubRows(rowsOf(cur?.adjSubRows, emptyAdj));
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!comId || !vendor || !invType) {
      setError('comid, vendor and invtype are required.');
      setLoading(false);
      return undefined;
    }
    (async () => {
      setLoading(true);
      setError('');
      try {
        const data = await fetchTcPaymentAdviceForm({
          comid: comId, page, randomid: randomId, vendor, amount: amountParam, desc, invtype: invType, descId,
        });
        if (!cancelled) applyContext(data);
      } catch (err) {
        if (!cancelled) {
          setCtx(null);
          setError(err.message || 'Failed to load the payment advice form.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [comId, page, randomId, vendor, amountParam, desc, invType, descId, reloadToken, applyContext]);

  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));

  const options = (rows) => (rows || []).map((row) => ({ value: row.id, label: row.name }));
  const orcOptions = useMemo(() => [{ value: '', label: 'Select' }, ...options(ctx?.orcOptions)], [ctx?.orcOptions]);
  const fixtureOptions = useMemo(() => [{ value: '', label: 'Select' }, ...options(ctx?.fixtures)], [ctx?.fixtures]);
  const vesselOptions = useMemo(() => [{ value: '', label: 'Select' }, ...options(ctx?.vessels)], [ctx?.vessels]);
  const fixtureVessel = useMemo(() => {
    const map = new Map();
    (ctx?.fixtures || []).forEach((row) => map.set(String(row.id), text(row.vesselId)));
    return map;
  }, [ctx?.fixtures]);

  const totals = useMemo(() => {
    // Legacy rounds each section sum to 2 decimals before adding (P:567-571).
    const sum = (rows) => Number(rows.reduce((total, row) => total + num(row.amount), 0).toFixed(2));
    const paid = (ctx?.paidRows || []).reduce((total, row) => total + num(row.pAmt), 0);
    const balance = num(form.invoicedAmt) - paid;
    const finalAmt = balance + sum(addRows) + sum(adjAddRows) - sum(adjSubRows) - sum(subRows);
    return {
      balance,
      finalAmt,
      exchanged: finalAmt * num(form.exchangeRate),
    };
  }, [addRows, subRows, adjAddRows, adjSubRows, form.invoicedAmt, form.exchangeRate, ctx?.paidRows]);

  const updateRow = (setter) => (id, patch) => setter((rows) => rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  const addRow = (rows, setter, factory) => {
    if (rows.length && isBlankRow(rows[rows.length - 1]) && !text(rows[rows.length - 1].orcId)) return;
    setter([...rows, factory()]);
  };
  const removeRow = async (rows, setter, id, factory) => {
    if (rows.length <= 1) {
      setter([factory()]);
      return;
    }
    const ok = await confirm({
      title: 'Confirmation',
      message: 'Are you sure you want to remove this entry permanently?',
      confirmLabel: 'Remove',
      cancelLabel: 'Cancel',
    });
    if (ok) setter(rows.filter((row) => row.id !== id));
  };
  const onFixture = (setter) => (id, fixtureNo) => {
    setter((rows) => rows.map((row) => (row.id === id ? { ...row, fixtureNo, vessel: fixtureVessel.get(String(fixtureNo)) || '' } : row)));
  };

  const auth = ctx?.auth || {};
  const hasDraft = status != null;
  let actions = [];
  if (auth.creator && (!hasDraft || status === 0 || status === 2)) {
    actions = [
      { label: 'Submit to edit', variant: 'primary', status: 0 },
      { label: 'Send for Approval', variant: 'accent', status: auth.sendForApprovalStatus },
    ];
  } else if ((status === 1 || status === 4) && auth.approver1) {
    actions = [
      { label: 'Send for Review', variant: 'primary', status: 2 },
      { label: 'Submit & Approve', variant: 'accent', status: auth.hasApp2 ? 3 : 5 },
    ];
  } else if (status === 3 && auth.approver2) {
    actions = [
      { label: 'Send for Review', variant: 'primary', status: auth.hasApp1 ? 4 : 2 },
      { label: 'Submit & Approve', variant: 'accent', status: 5 },
    ];
  }

  const showBankVendor = totals.finalAmt >= 0;

  const requireField = async (condition, label, fieldId, message) => {
    if (condition) return true;
    await alert({ title: 'Missing Information', message: message || `Please fill ${label}.`, confirmLabel: 'OK' });
    focusField(fieldId);
    return false;
  };

  const validate = async (targetStatus) => {
    const checks = [
      [text(form.shipOwner), 'Payment Made By', 'shipOwner', 'Please select Payment Made By.'],
      [!showBankVendor || !(ctx.vendorBanking || []).length || text(form.vendorBankId), 'Banking Details', 'vendorBankId', 'Please select Banking Details.'],
      [showBankVendor || !(ctx.companyBanking || []).length || text(form.companyBankId), 'Banking Details', 'companyBankId', 'Please select Banking Details.'],
      [text(form.paymentType), 'Payment Type', 'paymentType', 'Please select Payment Type.'],
      [!ctx.showAccountLedger || text(form.accountLedger), 'Account Ledger', 'accountLedger', 'Please select Account Ledger.'],
      [text(form.atten), 'Attn', 'atten'],
      [text(form.poNo), 'PO No.', 'poNo'],
      [text(form.poDate), 'PO Date', 'poDate'],
      [text(form.incomInvoiceNo), 'Incoming Invoice No.', 'incomInvoiceNo'],
      [text(form.invoicedAmt), 'Invoiced Amount', 'invoicedAmt'],
      [num(form.exchangeRate) > 0, 'Exchange Rate', 'exchangeRate', 'Please enter an Exchange Rate above zero.'],
      [text(form.paymentTerms), 'Payment Terms', 'paymentTerms'],
      [text(form.paymentStatus), 'Payment Hold / Payment Payable', 'paymentStatus', 'Please select Payment Hold(Accrual) or Payment Payable.'],
    ];
    for (const [ok, label, fieldId, message] of checks) {
      // eslint-disable-next-line no-await-in-loop
      if (!(await requireField(Boolean(ok), label, fieldId, message))) return false;
    }
    for (const rows of [adjAddRows, adjSubRows]) {
      const touched = rows.find((row) => text(row.orcId) || text(row.fixtureNo) || text(row.vessel) || text(row.description) || text(row.amount));
      const partial = rows.find((row) => (
        (text(row.orcId) || text(row.fixtureNo) || text(row.vessel) || text(row.description) || text(row.amount))
        && !(text(row.orcId) && text(row.fixtureNo) && text(row.vessel) && text(row.amount))
      ));
      if (touched && partial) {
        await alert({ title: 'Missing Information', message: 'Please select all the fields in Adjustment', confirmLabel: 'OK' });
        return false;
      }
    }
    for (const rows of [addRows, subRows]) {
      if (rows.some((row) => num(row.amount) !== 0 && !text(row.orcId))) {
        await alert({ title: 'Missing Information', message: 'Please Select Cost Type', confirmLabel: 'OK' });
        return false;
      }
    }
    if (Number(targetStatus) === 1 && !(form.selApprovers || []).length) {
      await alert({ title: 'Missing Information', message: 'Please select Level 1 Approvers first.', confirmLabel: 'OK' });
      focusField('selApprovers');
      return false;
    }
    return true;
  };

  const buildFormData = (targetStatus) => {
    const fd = new FormData();
    const put = (key, value) => fd.append(key, value == null ? '' : String(value));
    put('comId', comId);
    put('page', page);
    put('randomId', randomId);
    put('vendor', vendor);
    put('amount', amountParam);
    put('invType', invType);
    put('desc', desc);
    put('descId', descId);
    put('paymentId', paymentId);
    put('status', targetStatus);
    Object.entries({
      shipOwner: form.shipOwner,
      paymentType: form.paymentType,
      atten: form.atten,
      poNo: form.poNo,
      poDate: form.poDate,
      incomInvoiceNo: form.incomInvoiceNo,
      incomInvoiceDate: form.incomInvoiceDate,
      invoicedAmt: form.invoicedAmt,
      exchangeRate: form.exchangeRate,
      exchangeCurrency: form.exchangeCurrency,
      paymentTerms: form.paymentTerms,
      description: form.description,
      accountLedger: form.accountLedger,
      vendorBankId: form.vendorBankId,
      companyBankId: form.companyBankId,
      paymentStatus: form.paymentStatus,
    }).forEach(([key, value]) => put(key, value));
    put('existingUpload', keptFiles.map((f) => f.file).join(','));
    put('existingUploadName', keptFiles.map((f) => f.name).join(','));
    fd.append('selApprovers', JSON.stringify(form.selApprovers || []));
    const lines = (rows) => rows.filter((r) => !isBlankRow(r)).map(({ orcId, description, amount }) => ({ orcId, description, amount }));
    const adj = (rows) => rows.filter((r) => !isBlankRow(r) || text(r.fixtureNo) || text(r.orcId))
      .map(({ orcId, fixtureNo, vessel, description, amount }) => ({ orcId, fixtureNo, vessel, description, amount }));
    fd.append('addRows', JSON.stringify(lines(addRows)));
    fd.append('subRows', JSON.stringify(lines(subRows)));
    fd.append('adjAddRows', JSON.stringify(adj(adjAddRows)));
    fd.append('adjSubRows', JSON.stringify(adj(adjSubRows)));
    files.forEach((file) => fd.append('attach_file', file));
    return fd;
  };

  const submit = async (targetStatus) => {
    if (!(await validate(targetStatus))) return;
    const ok = await confirm({
      title: 'Confirmation',
      message: 'Are you sure you want to save this data ?',
      confirmLabel: 'OK',
      cancelLabel: 'Cancel',
    });
    if (!ok) return;
    setSaving(true);
    setError('');
    try {
      await saveTcPaymentAdvice(buildFormData(targetStatus));
      await alert({ title: 'Saved', message: `${invType} added/updated successfully.`, confirmLabel: 'OK' });
      setReloadToken((token) => token + 1);
    } catch (err) {
      setError(err.message || 'Failed to save the payment advice.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSaving(false);
    }
  };

  const submitPaid = async (payment, values) => {
    const fd = new FormData();
    fd.append('amount', values.amount);
    fd.append('amountEx', values.amountEx || '');
    fd.append('paymentDate', values.paymentDate);
    fd.append('remarks', values.remarks);
    fd.append('existingUpload', values.keptFiles);
    fd.append('existingUploadName', values.keptNames);
    values.files.forEach((file) => fd.append('mul_file', file));
    await saveTcPaymentAdvicePaid(payment.paymentId, fd);
    setPaidModal(null);
    await alert({ title: 'Saved', message: 'Payment paid details saved successfully.', confirmLabel: 'OK' });
    setReloadToken((token) => token + 1);
  };

  const rowAction = async (action, payment) => {
    try {
      if (action === 'pdf') {
        await downloadTcPaymentAdvicePdf(payment.paymentId);
        return;
      }
      const message = action === 'reopen'
        ? 'Are you sure you want to open this record ?'
        : 'Are you sure you want to Delete this Payment?';
      const ok = await confirm({ title: 'Confirmation', message, confirmLabel: 'OK', cancelLabel: 'Cancel' });
      if (!ok) return;
      setSaving(true);
      if (action === 'reopen') await reopenTcPaymentAdvice(payment.paymentId);
      else await deleteTcPaymentAdvice(payment.paymentId);
      await alert({
        title: 'Done',
        message: action === 'reopen' ? `${invType} opened.` : `${invType} deleted successfully.`,
        confirmLabel: 'OK',
      });
      setReloadToken((token) => token + 1);
    } catch (err) {
      setError(err.message || 'Action failed.');
    } finally {
      setSaving(false);
    }
  };

  const toolbar = (
    <div className={fi.toolbar}>
      <Button variant="outline" label="Back" href={backHref} disabled={saving} />
      {actions.map((action) => (
        <Button
          key={action.label}
          variant={action.variant}
          label={action.label}
          onClick={() => submit(action.status)}
          disabled={loading || saving || !ctx}
        />
      ))}
      {paymentId ? (
        <Button variant="outline" label="Generate PDF" onClick={() => rowAction('pdf', { paymentId })} disabled={loading || saving} />
      ) : null}
    </div>
  );

  const paymentTypeOptions = useMemo(() => {
    const rows = [...(ctx?.paymentTypes || [])];
    const current = form.paymentType;
    if (current && !rows.some((row) => row.id === current)) rows.push({ id: current, name: current });
    return options(rows);
  }, [ctx?.paymentTypes, form.paymentType]);

  const currencyOptions = useMemo(() => options(ctx?.currencies), [ctx?.currencies]);
  const costSheetHref = appPath(`/internal-user/vc/ops-tc/cost-sheet?comid=${encodeURIComponent(comId)}`);
  const saved = ctx?.savedPayments || [];
  const requests = ctx?.requestRows || [];
  const current = ctx?.current;
  const summary = useStickySummary(Boolean(!loading && ctx));

  return (
    <div className={`zafira-page ${fi.page} ${tc.root}`}>
      {ctx ? (
        <VoyageOpsHeading
          title="Payment Advice"
          voyageNo={ctx.tcNo}
          vesselName={[ctx.vesselName, ctx.vendorName || vendor].filter(Boolean).join(' · ')}
          worksheetHref={costSheetHref}
          breadcrumbs={[
            { label: 'SOC', href: appPath('/internal-user/vc') },
            { label: 'TC Ops', href: appPath('/internal-user/vc/ops-tc/in-ops-glance') },
            { label: 'Contract Finance', href: backHref },
          ]}
          currentPage="Payment Advice"
        />
      ) : null}
      {(loading || saving) ? <LoadingOverlay show label={saving ? 'Saving...' : 'Loading...'} /> : null}
      {toolbar}

      <div className={fi.pageHead}>
        <div className={fi.pageSub}>
          <span><b>{ctx?.heading || invType.toUpperCase()}</b></span>
          {ctx && hasDraft ? (
            <span className={`${rpc.statusPill} ${status === 2 || status === 4 ? rpc.statusPillHold : ''}`}>
              Status {status}: {STATUS_TEXT[status] || ''}
            </span>
          ) : null}
          {ctx?.cpDate ? <span>CP <b>{ctx.cpDate}</b></span> : null}
          {ctx ? <RouteChips cls={fi} ports={[ctx.delPort, ctx.reDelPort]} /> : null}
          {current?.lastUpdatedBy || current?.lastUpdatedAt ? (
            <span>LAST UPDATED BY/TIME: <b>{[current.lastUpdatedBy, current.lastUpdatedAt].filter(Boolean).join(' - ')}</b></span>
          ) : null}
        </div>
      </div>
      {error ? <div className={fi.error}>{error}</div> : null}

      {!loading && ctx ? (
        <>
          <div className={rpc.infoCards}>
            <div className={rpc.infoCard}>
              <div className={rpc.icHead}>{ICONS.doc}<span>To</span></div>
              {(ctx.vendorAddress || []).length
                ? ctx.vendorAddress.map((line, index) => <div key={line} className={index ? tc.toLine : tc.toName}>{line}</div>)
                : <div className={tc.toLine}>—</div>}
            </div>
            <div className={rpc.infoCard}>
              <div className={rpc.icHead}>{ICONS.route}<span>Hire Details</span></div>
              {[['TC No', ctx.tcNo], ['Vessel', ctx.vesselName], ['CP Date', ctx.cpDate], ['DEL', ctx.delPort], ['RE DEL', ctx.reDelPort]].map(([key, value]) => (
                <div key={key} className={rpc.icRow}><span className={rpc.icK}>{key}</span><span className={rpc.icV}>{value || '-'}</span></div>
              ))}
            </div>
            <div className={rpc.infoCard}>
              <div className={rpc.icHead}>{ICONS.money}<span>Amount</span></div>
              <div className={rpc.icRow}><span className={rpc.icK}>{ctx.desc}</span><Usd value={form.invoicedAmt} /></div>
              {(ctx.paidRows || []).map((paid) => (
                <div key={paid.paymentId} className={rpc.icRow}><span className={rpc.icK}>Amount Paid {paid.incomInvoiceNo}</span><Usd value={paid.pAmt} /></div>
              ))}
              <div className={rpc.icRow}><span className={rpc.icK}>Balance Outstanding</span><Usd value={totals.balance} /></div>
            </div>
          </div>

          <Card num="1" title="Payment Details">
            <div className={fi.grid3}>
              <SelectField
                id="shipOwner"
                label="Payment Made By"
                required
                value={form.shipOwner}
                options={options(ctx.shipOwners)}
                onChange={(value) => set('shipOwner', value)}
              />
              <div>
                {showBankVendor ? (
                  <SelectField
                    id="vendorBankId"
                    label="Banking Details"
                    required
                    value={form.vendorBankId}
                    options={options(ctx.vendorBanking)}
                    onChange={(value) => set('vendorBankId', value)}
                  />
                ) : (
                  <SelectField
                    id="companyBankId"
                    label="Banking Details"
                    required
                    value={form.companyBankId}
                    options={options(ctx.companyBanking)}
                    onChange={(value) => set('companyBankId', value)}
                  />
                )}
                {showBankVendor && !(ctx.vendorBanking || []).length ? (
                  <p className={tc.fieldNote}>No banking details on file for this vendor.</p>
                ) : null}
              </div>
              <SelectField
                id="paymentType"
                label="Payment Type"
                required
                value={form.paymentType}
                options={paymentTypeOptions}
                onChange={(value) => set('paymentType', value)}
              />
            </div>
            <div className={`${fi.grid4} ${fi.mt14}`}>
              {ctx.showAccountLedger ? (
                <SelectField
                  id="accountLedger"
                  label="Account Ledger"
                  required
                  value={form.accountLedger}
                  options={options(ctx.accountLedgers)}
                  onChange={(value) => set('accountLedger', value)}
                />
              ) : null}
              <TextField id="atten" label="Attn" required value={form.atten} onChange={(value) => set('atten', value)} />
              <TextField id="poNo" label="PO No." required value={form.poNo} onChange={(value) => set('poNo', value)} />
              <Field id="poDate" label={<Req>PO Date</Req>} className={fi.field}>
                <DmyDateInput id="poDate" value={form.poDate || ''} onChange={(value) => set('poDate', value)} />
              </Field>
              <TextField id="incomInvoiceNo" label="Incoming Invoice No." required value={form.incomInvoiceNo} onChange={(value) => set('incomInvoiceNo', value)} />
              <Field id="incomInvoiceDate" label="Incoming Invoice Date" className={fi.field}>
                <DmyDateInput id="incomInvoiceDate" value={form.incomInvoiceDate || ''} onChange={(value) => set('incomInvoiceDate', value)} />
              </Field>
              <TextField id="invoicedAmt" label="Invoiced Amount (USD)" required decimal value={form.invoicedAmt} onChange={(value) => set('invoicedAmt', value)} />
              <TextField id="paymentTerms" label="Payment Terms" required value={form.paymentTerms} onChange={(value) => set('paymentTerms', value)} />
            </div>
            <div className={`${fi.grid4} ${fi.mt14}`}>
              <ReadOnlyField id="delDate" label="Delivery Date" value={ctx.delDate} />
              <ReadOnlyField id="reDelDate" label="Re Delivery Date" value={ctx.reDelDate} />
            </div>
            <div className={fi.mt14}>
              <Field id="description" label="Description" className={fi.field}>
                <textarea
                  id="description"
                  className={fi.textarea}
                  value={form.description || ''}
                  onChange={(e) => set('description', e.target.value)}
                />
              </Field>
            </div>
          </Card>

          <Card num="2" title="Exchange Details">
            <div className={fi.grid3}>
              <TextField id="exchangeRate" label="Exchange Rate" required decimal value={form.exchangeRate} onChange={(value) => set('exchangeRate', value)} />
              <SelectField
                id="exchangeCurrency"
                label="Exchange To Currency"
                value={form.exchangeCurrency}
                options={currencyOptions}
                onChange={(value) => set('exchangeCurrency', value)}
              />
            </div>
          </Card>

          <Card num="3" title="Adjustments">
            {[
              ['add', 'Add Adjustment', adjAddRows, setAdjAddRows, emptyAdj, true],
              ['add', 'Other Add', addRows, setAddRows, emptyLine, false],
              ['less', 'Less Adjustment', adjSubRows, setAdjSubRows, emptyAdj, true],
              ['less', 'Other Less', subRows, setSubRows, emptyLine, false],
            ].map(([tag, title, rows, setter, factory, adjustment]) => (
              <LineSection
                key={title}
                tag={tag}
                title={title}
                rows={rows}
                costKey="orcId"
                adjustment={adjustment}
                costOptions={orcOptions}
                fixtureOptions={fixtureOptions}
                vesselOptionsFor={(row) => vesselOptions.filter((o) => !o.value
                  || String(o.value) === (fixtureVessel.get(String(row.fixtureNo)) || '-')
                  || String(o.value) === String(row.vessel))}
                onFixture={onFixture(setter)}
                onAdd={() => addRow(rows, setter, factory)}
                onRemove={(id) => removeRow(rows, setter, id, factory)}
                onUpdate={updateRow(setter)}
                addLabel="Add"
              />
            ))}
          </Card>

          {/* Spot pattern: the title scrolls with the page; the tiles dock to the bottom of the screen until their section is reached. */}
          <div ref={summary.headRef} className={fi.payableSummaryInPlaceHead}>
            <span className={fi.cardNum}>4</span>
            <div className={fi.cardTitle}>Final Amount</div>
          </div>
          <section
            ref={summary.cardRef}
            className={[fi.card, fi.stickyPayableSummary, tc.noDockPhone, summary.stuck ? fi.stickyPayableSummaryStuck : ''].filter(Boolean).join(' ')}
          >
            <div className={`${fi.summaryTiles} ${tc.tiles2}`}>
              <div className={`${fi.summaryTile} ${fi.tileNavy}`}>
                <div className={fi.stLabel}>Final Amount (USD) to Pay</div>
                <div className={`${fi.stValue} ${isNegativeAmount(totals.finalAmt) ? tc.negOnDark : ''}`} id="finalAmt">{formatAmount(totals.finalAmt)}</div>
              </div>
              <div className={`${fi.summaryTile} ${fi.tileGrey}`}>
                <div className={fi.stLabel}>{form.exchangeCurrency ? `Exchange To Currency (${form.exchangeCurrency})` : 'Exchange To Currency'}</div>
                <div className={`${fi.stValue} ${Number.isFinite(totals.exchanged) ? negClass(totals.exchanged) : ''}`}>{Number.isFinite(totals.exchanged) ? formatAmount(totals.exchanged) : '—'}</div>
              </div>
            </div>
          </section>

          <Card num="5" title="Documents & Approval">
            <AttachmentDropzone
              files={files}
              existing={keptFiles.map((item) => ({ ...item, url: attachmentUrl(item.file) }))}
              onAddFiles={(added) => setFiles((current) => [...current, ...added])}
              onRemoveFile={(index) => setFiles((current) => current.filter((_, i) => i !== index))}
              onRemoveExisting={(item) => setKeptFiles((list) => list.filter((f) => f.file !== item.file))}
            />
            <div className={rpc.statusApproverRow}>
              <div className={fi.field} id="paymentStatus" data-field="paymentStatus">
                <span className={fi.fieldLabel}>Payment</span>
                <PaymentStatusSwitch
                  value={form.paymentStatus}
                  payableLabel="Payment Payable"
                  holdLabel="Payment Hold(Accrual)"
                  onChange={(value) => set('paymentStatus', value)}
                />
              </div>
              <div className={`${fi.field} ${rpc.approverField}`} id="selApprovers" data-field="selApprovers">
                <span className={fi.fieldLabel}>Level 1 Approver</span>
                <CountryMultiSelect
                  options={ctx.approvers || []}
                  value={form.selApprovers || []}
                  onChange={(value) => set('selApprovers', value)}
                  placeholder="Choose Approver..."
                  searchPlaceholder="Search approver..."
                />
              </div>
            </div>
          </Card>

          <Card num="6" title="Saved Payments">
              <TableScrollCue className={fi.tableWrap}>
                <table className={`${fi.existingTable} ${own.savedTable}`}>
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Statement Date</th>
                      <th>Statement No.</th>
                      <th>Type</th>
                      <th>SOA ID / Payment No.</th>
                      <th>Amount</th>
                      <th>Generate PDF</th>
                      <th>Payment Actioned</th>
                      <th>Attachment</th>
                      {auth.isMgmtUser ? <th>Delete</th> : null}
                      {auth.isMgmtUser ? <th>Open</th> : null}
                      <th>LAST UPDATED BY/TIME</th>
                    </tr>
                  </thead>
                  <tbody>
                    {!saved.length && !requests.length ? (
                      <tr>
                        <td colSpan={9} className={own.empty}>Sorry , currently zero(0) records added.</td>
                      </tr>
                    ) : null}
                    {saved.map((row, index) => (
                      <tr key={row.paymentId}>
                        <td>{index + 1}.</td>
                        <td>{row.statementDate}</td>
                        <td>{row.statementNo}</td>
                        <td>{row.type}</td>
                        <td>{row.paymentNo}</td>
                        <td className={negClass(row.amount)}>{formatAmount(row.amount)}</td>
                        <td><Button size="sm" variant="outline" label="PDF" onClick={() => rowAction('pdf', row)} /></td>
                        <td>
                          <Button
                            size="sm"
                            variant={row.paid.hold ? 'danger' : 'primary'}
                            label={row.paid.hold ? 'Payment Hold' : 'Payment Actioned'}
                            onClick={() => setPaidModal(row)}
                          />
                        </td>
                        <td><SavedAttachmentLinks items={savedAttachments(row.upload, row.uploadName)} /></td>
                        {auth.isMgmtUser ? (
                          <td><Button size="sm" variant="danger" label="Delete" onClick={() => rowAction('delete', row)} /></td>
                        ) : null}
                        {auth.isMgmtUser ? (
                          <td><Button size="sm" variant="outline" label="Open" onClick={() => rowAction('reopen', row)} /></td>
                        ) : null}
                        <td>{[row.lastUpdatedBy, row.lastUpdatedAt].filter(Boolean).join(' - ') || '-'}</td>
                      </tr>
                    ))}
                    {requests.map((row, index) => (
                      <tr key={`req-${row.reqId}`}>
                        {/* Legacy payment_otherstc.php:1785-1794: own numbering, PAYMENT_NO as Statement No., SOA_NO alone. */}
                        <td>{index + 1}.</td>
                        <td>{row.date}</td>
                        <td>{row.paymentNo}</td>
                        <td>{row.type}</td>
                        <td>{row.soaNo}</td>
                        <td className={negClass(row.amount)}>{formatAmount(row.amount)}</td>
                        <td />
                        <td><Button size="sm" variant="primary" label="Payment Actioned" onClick={() => setRequestModal(row)} /></td>
                        <td><SavedAttachmentLinks items={savedAttachments(row.upload, row.uploadName)} /></td>
                        {auth.isMgmtUser ? <td /> : null}
                        {auth.isMgmtUser ? <td /> : null}
                        <td />
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScrollCue>
          </Card>

          {toolbar}
        </>
      ) : null}

      {paidModal ? (
        <PaidModal key={paidModal.paymentId} payment={paidModal} onClose={() => setPaidModal(null)} onSubmit={(values) => submitPaid(paidModal, values)} />
      ) : null}
      {requestModal ? <RequestViewModal request={requestModal} onClose={() => setRequestModal(null)} /> : null}
    </div>
  );
}
