import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AttachmentDropzone,
  RowAddButton,
  RowDelButton,
  Button,
  CardSelect,
  DmyDateInput,
  Field,
  LoadingOverlay,
  useAlert,
  useConfirm,
} from '@bainbridge/shared-ui';
import { appPath, attachmentUrl } from '@bainbridge/shared-routing';
import {
  downloadRequestPortCostPdf,
  fetchRequestPortCostForm,
  fetchRequestPortCostVendorBanking,
  receiveRequestPortCostPayment,
  saveRequestPortCost,
} from '../../../services/opsVc.js';
import CountryMultiSelect from '../masters/port-cost-type/CountryMultiSelect.jsx';
import { groupPaymentsAppPath } from '../../../constants/combinedSoaPayablePageHeaders.js';
import OpsVcBackHeaderActions from './OpsVcBackHeaderActions.jsx';
import { usePageHeaderHeading } from '../PageHeaderContext.jsx';
/* Shared Invoices/Payments card system (Freight Invoice Creation). */
import fi from './OpsVcFreightInvoicePage.module.css';
import s from './OpsVcRequestPortCostPage.module.css';

const PAGE_TITLE = 'Operational Costs Payment';

const STATUS_LABELS = {
  0: 'Draft',
  1: 'Awaiting Level 1 approval',
  2: 'Returned for review',
  3: 'Awaiting Level 2 approval',
  4: 'Returned to Level 1',
  5: 'Approved',
};

const EMPTY_LINE = () => ({
  id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
  orcId: '',
  description: '',
  amount: '',
});

const EMPTY_ADJ_LINE = () => ({
  id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
  orcId: '',
  fixtureNo: '',
  vessel: '',
  description: '',
  amount: '',
});

function parseAmount(value) {
  const n = Number(String(value ?? '').replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : 0;
}

function money2(value) {
  return Number(parseAmount(value).toFixed(2));
}

function formatMoney(value) {
  return money2(value).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function strOrEmpty(value) {
  if (value == null) return '';
  return String(value).trim();
}

function splitCsv(value) {
  return String(value || '').split(',').map((part) => part.trim()).filter(Boolean);
}

function withClientIds(rows, factory) {
  if (!Array.isArray(rows) || !rows.length) return [factory()];
  return rows.map((row) => ({
    ...factory(),
    ...row,
    id: row.id || `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    orcId: strOrEmpty(row.orcId),
    fixtureNo: strOrEmpty(row.fixtureNo),
    vessel: strOrEmpty(row.vessel),
    description: strOrEmpty(row.description),
    amount: row.amount == null || row.amount === '' ? '' : String(row.amount),
  }));
}

/**
 * Voyage port chips: "King Fahd / King Fahad / Yanbu-King Fahd, Jeddah" →
 * ["King Fahd", "Jeddah"] (first alias of each port, as on Freight Invoice).
 */
function getScrollParent(node) {
  let current = node?.parentElement || null;
  while (current) {
    const { overflowY } = window.getComputedStyle(current);
    if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') return current;
    current = current.parentElement;
  }
  return document.scrollingElement || document.documentElement;
}

function portChips(ports) {
  return [...new Set(
    String(ports || '')
      .split(/[,;\n]+/)
      .map((port) => port.split('/')[0].trim())
      // Legacy get*PortNameArr…WithoutTBN skips placeholder "TBN" ports.
      .filter((port) => port && port !== 'TBN'),
  )];
}

function RequiredLabel({ children }) {
  return (
    <>
      {children} <span className={fi.req}>*</span>
    </>
  );
}

function PageHeading({ voyageNo, backHref }) {
  const setHeading = usePageHeaderHeading();
  useLayoutEffect(() => {
    setHeading({
      title: PAGE_TITLE,
      breadcrumbs: [
        { label: 'SOC', href: appPath('/internal-user/vc') },
        { label: 'Spot Ops', href: appPath('/internal-user/vc/ops/in-ops-glance') },
        { label: 'Contract Finance', href: backHref },
      ],
      currentPage: voyageNo ? `${PAGE_TITLE} – ${voyageNo}` : PAGE_TITLE,
    });
  }, [setHeading, voyageNo, backHref]);
  useEffect(() => () => setHeading(null), [setHeading]);
  return null;
}

function PaymentCard({ num, title, children }) {
  return (
    <section className={fi.card}>
      <div className={fi.cardHead}>
        <div className={fi.cardTitleRow}>
          <span className={fi.cardNum}>{num}</span>
          <div className={fi.cardTitle}>{title}</div>
        </div>
      </div>
      {children}
    </section>
  );
}

const INFO_ICONS = {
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

function InfoCard({ icon, title, rows }) {
  return (
    <div className={s.infoCard}>
      <div className={s.icHead}>
        {INFO_ICONS[icon]}
        <span>{title}</span>
      </div>
      {rows.map(([key, value]) => (
        <div key={key} className={s.icRow}>
          <span className={s.icK}>{key}</span>
          <span className={s.icV}>{value}</span>
        </div>
      ))}
    </div>
  );
}

function Usd({ value }) {
  return (
    <>
      {formatMoney(value)}
      {' '}<span className={s.curCode}>USD</span>
    </>
  );
}

function FormSelect({ id, label, value, options, onChange, placeholder = 'Select' }) {
  return (
    <Field id={id} label={label} className={fi.field}>
      <div className={fi.cardSelect} data-field={id}>
        <CardSelect
          id={id}
          value={value || ''}
          options={options}
          placeholder={placeholder}
          ariaLabel={typeof label === 'string' ? label : id}
          align="start"
          onChange={onChange}
        />
      </div>
    </Field>
  );
}

function ReadonlyField({ id, label, value }) {
  return (
    <Field id={id} label={label} className={`${fi.field} ${fi.readonly}`}>
      <input id={id} className={fi.input} readOnly value={value ?? ''} />
    </Field>
  );
}

function focusMandatoryField(fieldId) {
  if (!fieldId || typeof document === 'undefined') return false;

  const byId = document.getElementById(fieldId);
  const byData = document.querySelector(`[data-field="${CSS.escape(fieldId)}"]`);
  const byLabel = document.querySelector(`label[for="${CSS.escape(fieldId)}"]`);
  const container = byData
    || byId?.closest('[class*="field"]')
    || byLabel?.parentElement
    || byId;

  let focusable = null;
  if (byId && typeof byId.focus === 'function' && !byId.disabled) {
    focusable = byId;
  } else if (byData) {
    focusable = byData.querySelector(
      'button:not([disabled]), input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), select:not([disabled])',
    );
  }
  if (!focusable && container) {
    focusable = container.querySelector(
      'button:not([disabled]), input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), select:not([disabled])',
    );
  }

  const scrollTarget = focusable || container || byData || byId;
  if (!scrollTarget) return false;

  scrollTarget.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });

  if (container?.classList && s.fieldHighlight) {
    container.classList.add(s.fieldHighlight);
    window.setTimeout(() => container.classList.remove(s.fieldHighlight), 2500);
  }

  const applyFocus = () => {
    const el = focusable || document.getElementById(fieldId);
    if (!el || typeof el.focus !== 'function') return;
    try {
      el.focus({ preventScroll: true });
    } catch {
      el.focus();
    }
    if (typeof el.select === 'function' && el.tagName === 'INPUT') {
      try { el.select(); } catch { /* ignore */ }
    }
  };

  applyFocus();
  window.requestAnimationFrame(() => {
    applyFocus();
    window.setTimeout(applyFocus, 50);
    window.setTimeout(applyFocus, 150);
    window.setTimeout(applyFocus, 300);
  });
  return true;
}

async function alertThenFocus(alertFn, alertOpts, fieldId) {
  focusMandatoryField(fieldId);
  await alertFn(alertOpts);
  await new Promise((resolve) => {
    window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        focusMandatoryField(fieldId);
        resolve();
      }, 80);
    });
  });
}

function BankingPanel({ detail, cBankCheck, onCBankCheckChange }) {
  if (!detail) return null;
  return (
    <div className={s.bankPanel}>
      <table>
        <tbody>
          <tr><td>Address</td><td>{detail.address || '—'}</td></tr>
          <tr><td>Beneficiary A/C No.</td><td>{detail.accountNo || '—'}</td></tr>
          <tr><td>Beneficiary Bank</td><td>{detail.bank || detail.name || '—'}</td></tr>
          <tr><td>Beneficiary Bank Address</td><td>{detail.bankAddress || '—'}</td></tr>
          <tr><td>Beneficiary Bank Swift Code</td><td>{detail.swiftCode || '—'}</td></tr>
          <tr><td>IBAN No.</td><td>{detail.ibanNo || '—'}</td></tr>
          <tr><td>FED ABA</td><td>{detail.fedAba || '—'}</td></tr>
          <tr>
            <td colSpan={2}>
              <label className={s.corrCheck}>
                <input
                  type="checkbox"
                  checked={Boolean(cBankCheck)}
                  onChange={(event) => onCBankCheckChange?.(event.target.checked)}
                />
                CORRESPONDENT DETAILS
              </label>
            </td>
          </tr>
          {cBankCheck ? (
            <>
              <tr><td>Correspondent Bank Name</td><td>{detail.correspondentBankName || '—'}</td></tr>
              <tr><td>Correspondent Bank Address</td><td>{detail.correspondentBankAddress || '—'}</td></tr>
              <tr><td>Account Number</td><td>{detail.correspondentAccountNo || '—'}</td></tr>
              <tr><td>Swift Code</td><td>{detail.correspondentSwiftCode || '—'}</td></tr>
              {detail.ifsc ? <tr><td>IFSC</td><td>{detail.ifsc}</td></tr> : null}
            </>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

function AdjustmentSection({
  tag,
  title,
  rows,
  orcOptions,
  fixtureOptions = [],
  vesselOptions = [],
  onFixtureChange,
  onAdd,
  onRemove,
  onUpdate,
  adjustment = false,
}) {
  const rowClass = `${s.adjRow} ${adjustment ? s.adjRowFull : s.adjRowSimple}`;
  return (
    <div className={s.adjSection}>
      <div className={s.adjHead}>
        <span className={`${s.tag} ${tag === 'less' ? s.tagLess : s.tagAdd}`}>
          {tag === 'less' ? 'Less' : 'Add'}
        </span>
        <span className={s.adjSublabelText}>{title}</span>
      </div>
      <div className={`${rowClass} ${s.adjColHead}`} aria-hidden>
        <span>{adjustment ? 'Cost' : 'Type'}</span>
        {adjustment ? <span>Fixture No</span> : null}
        {adjustment ? <span>Vessel</span> : null}
        <span>Desc</span>
        <span>Amount</span>
        <span />
      </div>
      {rows.map((row) => (
        <div key={row.id} className={rowClass}>
          <div className={s.adjSelect}>
            <CardSelect
              value={row.orcId || ''}
              options={orcOptions}
              placeholder="Select"
              ariaLabel={`${title} cost type`}
              align="start"
              onChange={(value) => onUpdate(row.id, { orcId: value })}
            />
          </div>
          {adjustment ? (
            <>
              <div className={s.adjSelect}>
                <CardSelect
                  value={row.fixtureNo || ''}
                  options={fixtureOptions}
                  placeholder="Select"
                  ariaLabel={`${title} fixture`}
                  align="start"
                  onChange={(value) => onFixtureChange?.(row.id, value)}
                />
              </div>
              <div className={s.adjSelect}>
                <CardSelect
                  value={row.vessel || ''}
                  options={vesselOptions}
                  placeholder="Select"
                  ariaLabel={`${title} vessel`}
                  align="start"
                  onChange={(value) => onUpdate(row.id, { vessel: value })}
                />
              </div>
            </>
          ) : null}
          <input
            className={fi.input}
            value={row.description}
            placeholder="Description…"
            aria-label={`${title} description`}
            onChange={(event) => onUpdate(row.id, { description: event.target.value })}
          />
          <input
            className={fi.input}
            value={row.amount}
            placeholder="Amount"
            inputMode="decimal"
            aria-label={`${title} amount`}
            onChange={(event) => onUpdate(row.id, { amount: event.target.value })}
          />
          <RowDelButton aria-label={`Remove ${title} row`} onClick={() => onRemove(row.id)} />
        </div>
      ))}
      <div className={s.adjAddRow}>
        <RowAddButton title="Add row" aria-label={`Add ${title} row`} onClick={onAdd} />
      </div>
    </div>
  );
}

/**
 * React port of PHP request_port_cost.php (Operational Costs / Others payment).
 */
function todayDmy() {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  return `${dd}-${mm}-${now.getFullYear()}`;
}

/**
 * Legacy "Paid Payment" (request_port_cost.php openWin1 → options.php id=47
 * getPaymentInvoicePaymentDetails, saved by insertRequestUploadDetails): Amount To Pay,
 * Date, Remarks, Amount Paid (USD), Amount Paid in the request's exchange currency, and
 * attachments. Only management users or users with payment access may edit Amount Paid and
 * submit; an accrual shows "Payment Hold".
 */
function PaidPaymentModal({ request, canPay, costDesc, onClose, onSubmit }) {
  const amountToPay = money2(request?.amount);
  const currency = strOrEmpty(request?.exchangeCurrency);
  const showExchange = currency !== '' && currency !== 'USD';
  const [date, setDate] = useState(strOrEmpty(request?.pDate) || todayDmy());
  const [remarks, setRemarks] = useState(strOrEmpty(request?.pRemarks));
  const [amountPaid, setAmountPaid] = useState(
    request?.pAmt != null ? money2(request.pAmt).toFixed(2) : amountToPay.toFixed(2),
  );
  const [amountPaidEx, setAmountPaidEx] = useState(
    parseAmount(request?.pAmtEx) !== 0 ? money2(request.pAmtEx).toFixed(2) : '',
  );
  const [existing, setExisting] = useState(() => (request?.paymentAttachments || []).map((item, index) => ({
    key: `${item.file}-${index}`,
    file: item.file,
    name: item.name || item.file,
    url: attachmentUrl(item.file),
  })));
  const [files, setFiles] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!strOrEmpty(date)) {
      setError('Please enter the payment date.');
      return;
    }
    const raw = String(amountPaid ?? '').replace(/,/g, '').trim();
    if (raw === '' || !Number.isFinite(Number(raw))) {
      setError('Please enter the Amount Paid.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('amount', raw);
      fd.append('amountEx', showExchange ? String(amountPaidEx ?? '').trim() : '');
      fd.append('paymentDate', date);
      fd.append('remarks', remarks);
      fd.append('costDesc', costDesc || '');
      fd.append('existingUpload', existing.map((item) => item.file).join(','));
      fd.append('existingUploadName', existing.map((item) => item.name).join(','));
      files.forEach((file) => fd.append('mul_file', file));
      await onSubmit(fd);
    } catch (err) {
      setError(err.message || 'Failed to record payment.');
      setSaving(false);
    }
  };

  const hold = Boolean(request?.paymentHold);
  const dateField = (
    <div className={fi.paymentField}>
      <label htmlFor="ppDate">Date</label>
      <DmyDateInput id="ppDate" value={date} onChange={setDate} />
    </div>
  );

  // Portal to <body> so the dialog and its backdrop sit above the app sidebar (z-index 1000+).
  return createPortal(
    <div className={fi.page}>
    <div className={`${fi.modalBackdrop} ${s.paidBackdrop}`} role="presentation" onClick={onClose}>
      <div
        className={`${fi.paymentModal} ${hold ? s.paidModalSmall : s.paidModal}`}
        role="dialog"
        aria-modal="true"
        aria-label="Paid Payment"
        onClick={(event) => event.stopPropagation()}
      >
        <button type="button" className={fi.paymentClose} onClick={onClose} aria-label="Close">×</button>
        <h4 className={s.paidTitle}>
          Paid Payment{request?.paymentNo ? ` — ${request.paymentNo}` : ''}
        </h4>
        {hold ? (
          <div className={s.paidHoldBox}>
            <p className={s.paidHold}>Payment Hold</p>
            <p className={s.paidHoldText}>
              This request is an accrual (Payment Hold), so it cannot be marked as paid.
            </p>
            <div className={s.paidFooter}>
              <Button variant="outline" label="Close" onClick={onClose} />
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            {error ? <div className={fi.modalError}>{error}</div> : null}
            {/* USD only: one row of three. With an exchange currency: two rows of two
                (Amount To Pay | Date, then the two Amount Paid fields side by side). */}
            <div className={`${s.paidGrid} ${showExchange ? s.paidGridTwo : ''}`}>
              <div className={fi.paymentField}>
                <label htmlFor="ppAmountToPay">Amount To Pay</label>
                <input id="ppAmountToPay" className={fi.paymentReadonly} value={amountToPay.toFixed(2)} readOnly />
              </div>
              {showExchange ? dateField : null}
              <div className={fi.paymentField}>
                <label htmlFor="ppAmountPaid">Amount Paid (USD)</label>
                <input
                  id="ppAmountPaid"
                  inputMode="decimal"
                  placeholder="0.00"
                  className={canPay ? undefined : fi.paymentReadonly}
                  readOnly={!canPay}
                  value={amountPaid}
                  onChange={(event) => setAmountPaid(event.target.value)}
                />
              </div>
              {showExchange ? (
                <div className={fi.paymentField}>
                  <label htmlFor="ppAmountPaidEx">Amount Paid ({currency})</label>
                  <input
                    id="ppAmountPaidEx"
                    inputMode="decimal"
                    placeholder="0.00"
                    value={amountPaidEx}
                    onChange={(event) => setAmountPaidEx(event.target.value)}
                  />
                </div>
              ) : null}
              {showExchange ? null : dateField}
              <div className={`${fi.paymentField} ${s.paidWide}`}>
                <label htmlFor="ppRemarks">Remarks</label>
                <textarea
                  id="ppRemarks"
                  rows={2}
                  placeholder="Remarks.."
                  value={remarks}
                  onChange={(event) => setRemarks(event.target.value)}
                />
              </div>
            </div>

            <p className={fi.paymentAttachLabel}>Attachments</p>
            <AttachmentDropzone
              files={files}
              onAddFiles={(added) => setFiles((current) => [...current, ...added])}
              onRemoveFile={(index) => setFiles((current) => current.filter((_, i) => i !== index))}
              existing={existing}
              onRemoveExisting={(_item, index) => setExisting((current) => current.filter((_, i) => i !== index))}
            />

            <div className={s.paidFooter}>
              {canPay ? null : (
                <span className={s.paidNoAccess}>Only users with payment access can record a payment.</span>
              )}
              <Button variant="outline" label="Close" onClick={onClose} disabled={saving} />
              {canPay ? (
                <Button type="submit" variant="primary" label={saving ? 'Saving…' : 'Submit'} disabled={saving} />
              ) : null}
            </div>
          </form>
        )}
      </div>
    </div>
    </div>,
    document.body,
  );
}

function PaidPaymentsCard({ num, rows, onPaidPayment, onPdf }) {
  return (
    <PaymentCard num={num} title="Paid Payment">
      <div className={fi.tableWrap} id="request-port-cost-approved">
        <table className={`${fi.existingTable} ${s.paidTable}`}>
          <thead>
            <tr>
              <th>Fixture No</th>
              <th>Payment No.</th>
              <th>Account Type</th>
              <th>SOA Id</th>
              <th>Date</th>
              <th>Amount</th>
              <th>Amount Paid</th>
              <th>Paid On</th>
              <th>Creator</th>
              <th>PDF</th>
              <th>Paid Payment</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={11} className={fi.emptyExisting}>
                  No approved payments for this cost yet.
                </td>
              </tr>
            ) : rows.map((row) => (
              <tr key={row.reqId}>
                <td>{row.fixtureNo || '—'}</td>
                <td>{row.paymentNo || '—'}</td>
                <td>{row.accountType || '—'}</td>
                <td>{row.soaNo || '—'}</td>
                <td>{row.date || '—'}</td>
                <td>{formatMoney(row.amount)}</td>
                <td>{row.pAmt != null ? formatMoney(row.pAmt) : '—'}</td>
                <td>{row.pDate || '—'}</td>
                <td>{row.creator || '—'}</td>
                <td>
                  <Button size="sm" variant="outline" icon="download" label="Generate PDF" onClick={() => onPdf(row)} />
                </td>
                <td>
                  <Button
                    size="sm"
                    variant={row.paymentHold ? 'outline' : 'primary'}
                    label="Paid Payment"
                    onClick={() => onPaidPayment(row)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </PaymentCard>
  );
}

export default function OpsVcRequestPortCostPage() {
  const alert = useAlert();
  const confirm = useConfirm();
  const [searchParams] = useSearchParams();

  const id = searchParams.get('id') || '';
  const name = searchParams.get('name') || '';
  const page = searchParams.get('page') || '1';
  const voyageNo = searchParams.get('voyageNo') || searchParams.get('voyage_no') || '';

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [context, setContext] = useState(null);
  const [form, setForm] = useState({});
  const [reqId, setReqId] = useState('');
  const [requestStatus, setRequestStatus] = useState(null);
  const [addRows, setAddRows] = useState([EMPTY_LINE()]);
  const [subRows, setSubRows] = useState([EMPTY_LINE()]);
  const [adjAddRows, setAdjAddRows] = useState([EMPTY_ADJ_LINE()]);
  const [adjSubRows, setAdjSubRows] = useState([EMPTY_ADJ_LINE()]);
  const [attachFiles, setAttachFiles] = useState([]);
  const [existingUpload, setExistingUpload] = useState('');
  const [existingUploadName, setExistingUploadName] = useState('');
  const [vendorBanking, setVendorBanking] = useState([]);
  const [reloadToken, setReloadToken] = useState(0);
  const [paidRequest, setPaidRequest] = useState(null);
  const requestedDirtyRef = useRef(false);
  const summaryRef = useRef(null);
  const summaryHeadRef = useRef(null);
  const [summaryStuck, setSummaryStuck] = useState(false);

  const backHref = useMemo(() => {
    const comId = context?.comId || id.split(',')[4] || id.split(',')[0] || '';
    const params = new URLSearchParams({ comid: comId, page });
    if (voyageNo || context?.voyageNo) {
      params.set('voyageNo', voyageNo || context.voyageNo);
    }
    return appPath(`/internal-user/vc/ops/payment-grid?${params.toString()}`);
  }, [context?.comId, context?.voyageNo, id, page, voyageNo]);

  const accountTypeOptions = useMemo(() => {
    const rows = context?.accountTypes || [
      { id: 'Interim', name: 'Interim' },
      { id: 'Final', name: 'Final' },
    ];
    return [
      { value: '', label: 'Select' },
      ...rows.map((row) => ({
        value: String(row.id ?? row.value ?? row),
        label: row.name || row.label || String(row.id ?? row.value ?? row),
      })),
    ];
  }, [context?.accountTypes]);

  const currencyOptions = useMemo(() => {
    const rows = context?.currencies || [];
    return [
      { value: '', label: 'Select' },
      ...rows.map((row) => ({
        value: String(row.id ?? row.code ?? row.value ?? row),
        label: row.name || row.label || String(row.id ?? row.code ?? row.value ?? row),
      })),
    ];
  }, [context?.currencies]);

  const orcOptions = useMemo(
    () => [
      { value: '', label: 'Select' },
      ...(context?.orcOptions || []).map((row) => ({ value: row.id, label: row.name })),
    ],
    [context?.orcOptions],
  );
  const fixtureOptions = useMemo(
    () => [
      { value: '', label: 'Select' },
      ...(context?.fixtures || []).map((row) => ({ value: row.id, label: row.name })),
    ],
    [context?.fixtures],
  );
  const vesselOptions = useMemo(
    () => [
      { value: '', label: 'Select' },
      ...(context?.vessels || []).map((row) => ({ value: row.id, label: row.name })),
    ],
    [context?.vessels],
  );
  const vendorBankList = vendorBanking.length ? vendorBanking : (context?.vendorBanking || []);
  const fixtureVesselMap = useMemo(() => {
    const map = new Map();
    (context?.fixtures || []).forEach((row) => {
      if (row.id) map.set(String(row.id), strOrEmpty(row.vesselId));
    });
    return map;
  }, [context?.fixtures]);


  const auth = useMemo(() => {
    const fromCtx = context?.auth || {};
    return {
      creator: Boolean(fromCtx.creator ?? true),
      approver1: Boolean(fromCtx.approver1),
      approver2: Boolean(fromCtx.approver2),
      isMgmtUser: Boolean(fromCtx.isMgmtUser),
      canPay: Boolean(fromCtx.canPay),
      sendForApprovalStatus: Number(
        fromCtx.sendForApprovalStatus
          ?? context?.sendForApprovalStatus
          ?? 1,
      ),
      hasApp1: Boolean(fromCtx.hasApp1 ?? true),
      hasApp2: Boolean(fromCtx.hasApp2),
    };
  }, [context]);

  // Legacy setAmountTtlPayable / getDeduction: Total Payable = Vendor Invoice
  // Amount, Balance = invoice − Σ paid (P_AMT), Net = Balance + adds − lesses.
  const paidSummary = context?.paidSummary || {};
  const outstandingAmount = parseAmount(paidSummary.outstandingAmount ?? context?.outstandingAmount);
  const totalPaid = parseAmount(paidSummary.totalPaid);
  const paidLines = Array.isArray(paidSummary.paidLines) ? paidSummary.paidLines : [];
  const invoiceAmount = parseAmount(form.vendorInvoiceAmount);
  const balance = money2(invoiceAmount - totalPaid);
  const accrualLocked = Boolean(paidSummary.accrualApproved);
  // A line sitting in a Group Payment still in approval is edited on its SOA page, not here.
  const groupLines = Array.isArray(context?.groupPaymentLines) ? context.groupPaymentLines : [];
  const formLocked = accrualLocked || groupLines.length > 0;

  const totals = useMemo(() => {
    const addTotal = addRows.reduce((sum, row) => sum + parseAmount(row.amount), 0);
    const lessTotal = subRows.reduce((sum, row) => sum + parseAmount(row.amount), 0);
    const adjAddTotal = adjAddRows.reduce((sum, row) => sum + parseAmount(row.amount), 0);
    const adjLessTotal = adjSubRows.reduce((sum, row) => sum + parseAmount(row.amount), 0);
    const net = money2(balance + addTotal + adjAddTotal - lessTotal - adjLessTotal);
    const exchanged = parseAmount(form.exchangeRate) > 0
      ? money2(parseAmount(form.requestedToPay) * parseAmount(form.exchangeRate))
      : 0;
    return {
      addTotal: money2(addTotal),
      lessTotal: money2(lessTotal),
      adjAddTotal: money2(adjAddTotal),
      adjLessTotal: money2(adjLessTotal),
      net,
      exchanged,
    };
  }, [
    addRows,
    subRows,
    adjAddRows,
    adjSubRows,
    balance,
    form.exchangeRate,
    form.requestedToPay,
  ]);

  // Legacy getDeduction: a negative Net (recovering from the vendor) swaps the
  // vendor's bank list for the company's own accounts (banking_details).
  const isRecover = totals.net < 0;
  const bankingList = isRecover ? (context?.companyBankingDetails || []) : vendorBankList;
  const bankingOptions = [
    { value: '', label: 'Select' },
    ...bankingList.map((row) => ({ value: String(row.id), label: row.name || String(row.id) })),
  ];
  const selectedBanking = bankingList.find((row) => String(row.id) === String(form.bankingId || ''));
  const effectiveBankingId = selectedBanking ? String(selectedBanking.id) : '';
  const bankingDetail = !isRecover && selectedBanking ? selectedBanking : null;
  const showCreateBanking = !isRecover && vendorBankList.length === 0;
  const showAccountLedger = String(name || context?.costDesc || '').includes('Test Payment');
  // Legacy links to updatevendor.php?id=<vendor>; v5 opens that vendor's edit form in a new
  // tab so the payment being entered here is kept, then picks up the new banks on return.
  const createBankingHref = context?.vendorInternalId
    ? `/internal-user/vc/masters/vendor?${new URLSearchParams({ edit: context.vendorInternalId, from: 'payment' })}`
    : '/internal-user/vc/masters/vendor';

  const bankVendorId = context?.vendorId || '';
  useEffect(() => {
    if (!showCreateBanking || !bankVendorId) return undefined;
    let cancelled = false;
    const refresh = () => {
      if (document.visibilityState !== 'visible') return;
      fetchRequestPortCostVendorBanking(bankVendorId)
        .then((rows) => {
          if (!cancelled && Array.isArray(rows) && rows.length) setVendorBanking(rows);
        })
        .catch(() => {});
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [showCreateBanking, bankVendorId]);

  const voyageHint = useMemo(() => {
    const voy = String(voyageNo || context?.voyageNo || '');
    if (voy.startsWith('U')) return 'Payment From DUBAI A/C';
    if (voy.startsWith('S')) return 'Payment From SINGAPORE A/C';
    return '';
  }, [context?.voyageNo, voyageNo]);

  const costDesc = context?.costDesc || name || '—';

  const applyContext = useCallback((data) => {
    setContext(data);
    const current = data.currentRequest || null;
    const defaults = { ...(data.defaults || {}) };
    const prefill = current
      ? {
          ...defaults,
          ...current,
          selApprovers: Array.isArray(current.selApprovers)
            ? current.selApprovers.map(String)
            : (defaults.selApprovers || []),
        }
      : { ...defaults, selApprovers: defaults.selApprovers || [] };

    const bankingList = Array.isArray(data.vendorBanking) ? data.vendorBanking : [];
    setVendorBanking(bankingList);

    const invoiceAmt = strOrEmpty(prefill.vendorInvoiceAmount ?? prefill.invoiceAmt);

    setForm({
      accountType: strOrEmpty(prefill.accountType || defaults.accountType),
      paymentNo: strOrEmpty(prefill.paymentNo),
      date: strOrEmpty(prefill.date),
      bankingId: strOrEmpty(prefill.bankingId || prefill.nob || prefill.vendorSlaveId),
      cBankCheck: prefill.cBankCheck === true
        || prefill.cBankCheck === 'Yes'
        || prefill.cBankCheck === '1'
        || prefill.cBankCheck === 1,
      vendorInvoiceAmount: invoiceAmt,
      invoiceDate: strOrEmpty(prefill.invoiceDate),
      remarks: strOrEmpty(prefill.remarks),
      exchangeRate: strOrEmpty(prefill.exchangeRate),
      exchangeDate: strOrEmpty(prefill.exchangeDate),
      exchangeCurrency: strOrEmpty(prefill.exchangeCurrency),
      paymentStatus: strOrEmpty(prefill.paymentStatus),
      accLCode: strOrEmpty(prefill.accLCode),
      requestedToPay: strOrEmpty(prefill.requestedToPay ?? prefill.reqToPay),
      selApprovers: Array.isArray(prefill.selApprovers)
        ? prefill.selApprovers.map(String)
        : [],
    });

    // Legacy only pre-fills Requested To Pay for a new request ($flag = true),
    // from the Balance Outstanding; a saved request keeps its own value.
    requestedDirtyRef.current = Boolean(current);

    setReqId(strOrEmpty(current?.reqId || current?.requestId));
    setRequestStatus(current?.status != null ? Number(current.status) : null);
    setExistingUpload(strOrEmpty(current?.upload || current?.existingUpload));
    setExistingUploadName(strOrEmpty(current?.uploadName || current?.existingUploadName));
    setAttachFiles([]);

    setAddRows(withClientIds(current?.addRows, EMPTY_LINE));
    setSubRows(withClientIds(current?.subRows || current?.lessRows, EMPTY_LINE));
    setAdjAddRows(withClientIds(current?.adjAddRows, EMPTY_ADJ_LINE));
    setAdjSubRows(withClientIds(current?.adjSubRows || current?.adjLessRows, EMPTY_ADJ_LINE));
  }, []);

  useEffect(() => {
    if (!id) {
      setError('Payment context id is required.');
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError('');
      try {
        const data = await fetchRequestPortCostForm({
          id,
          name,
          page,
          voyageNo,
        });
        if (cancelled) return;
        applyContext(data);
      } catch (err) {
        if (!cancelled) {
          setContext(null);
          setError(err.message || 'Failed to load operational costs payment form.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [id, name, page, voyageNo, reloadToken, applyContext]);

  useEffect(() => {
    if (requestedDirtyRef.current) return;
    setForm((current) => {
      const next = balance.toFixed(2);
      if (String(current.requestedToPay || '') === next) return current;
      return { ...current, requestedToPay: next };
    });
  }, [balance, context]);

  // Freight Invoice sticky Payable Summary: the tiles float (with a lift shadow)
  // while the in-place "Payables" title is outside the scrollport.
  useEffect(() => {
    const el = summaryRef.current;
    const head = summaryHeadRef.current;
    if (!el || !head) {
      setSummaryStuck(false);
      return undefined;
    }
    const root = getScrollParent(el);
    const rootIsDocument = root === document.scrollingElement || root === document.documentElement;
    const observer = new IntersectionObserver(
      ([entry]) => {
        const floating = !entry.isIntersecting;
        setSummaryStuck((prev) => (prev === floating ? prev : floating));
      },
      { root: rootIsDocument ? null : root, threshold: 0, rootMargin: '0px' },
    );
    observer.observe(head);
    return () => observer.disconnect();
  }, [loading, context, formLocked]);

  const updateField = (key, value) => {
    if (key === 'requestedToPay') requestedDirtyRef.current = true;
    setForm((current) => ({ ...current, [key]: value }));
  };

  const updateLine = (rows, setRows, lineId, patch) => {
    setRows(rows.map((row) => (row.id === lineId ? { ...row, ...patch } : row)));
  };

  const addLine = (rows, setRows, factory = EMPTY_LINE) => {
    // Legacy AddNew*Row: only adds once the last row has cost type, description and amount.
    const last = rows[rows.length - 1];
    const filled = (value) => String(value || '').trim() !== '';
    if (last && !(filled(last.orcId) && filled(last.description) && filled(last.amount))) {
      return;
    }
    setRows([...rows, factory()]);
  };

  const removeLine = async (rows, setRows, lineId, factory = EMPTY_LINE) => {
    if (rows.length <= 1) {
      setRows([factory()]);
      return;
    }
    const ok = await confirm({
      title: 'Confirmation',
      message: 'Are you sure you want to remove this entry permanently?',
      confirmLabel: 'Remove',
      cancelLabel: 'Cancel',
    });
    if (!ok) return;
    setRows(rows.filter((row) => row.id !== lineId));
  };

  const onAdjFixtureChange = (rows, setRows, lineId, fixtureNo) => {
    const vessel = fixtureVesselMap.get(String(fixtureNo)) || '';
    updateLine(rows, setRows, lineId, { fixtureNo, vessel });
  };

  const filterLineRows = (rows) => rows
    .filter((row) => String(row.description || '').trim() || String(row.amount || '').trim())
    .map((row) => ({
      orcId: row.orcId,
      description: row.description,
      amount: row.amount,
    }));

  const filterAdjRows = (rows) => rows
    .filter((row) => (
      String(row.description || '').trim()
      || String(row.amount || '').trim()
      || String(row.fixtureNo || '').trim()
    ))
    .map((row) => ({
      orcId: row.orcId,
      fixtureNo: row.fixtureNo,
      vessel: row.vessel,
      description: row.description,
      amount: row.amount,
    }));

  const buildFormData = (status) => {
    const fd = new FormData();
    const append = (key, value) => {
      if (value == null) return;
      fd.append(key, typeof value === 'boolean' ? (value ? '1' : '0') : String(value));
    };

    append('id', id);
    append('name', name || costDesc);
    append('page', page);
    append('voyageNo', voyageNo || context?.voyageNo || '');
    append('comId', context?.comId);
    append('fcaId', context?.fcaId);
    append('vendorId', context?.vendorId);
    append('gradeId', context?.gradeId);
    append('nameId', context?.nameId);
    append('costName', context?.costName || context?.requestName);
    append('cpDate', context?.cpDate);
    append('status', status);
    if (reqId) append('reqId', reqId);

    append('accountType', form.accountType);
    append('paymentNo', form.paymentNo);
    append('date', form.date);
    append('bankingId', effectiveBankingId);
    append('accLCode', showAccountLedger ? form.accLCode : '');
    append('cBankCheck', form.cBankCheck ? 'Yes' : '');
    append('invoiceDate', form.invoiceDate);
    append('remarks', form.remarks);
    append('exchangeRate', form.exchangeRate);
    append('exchangeDate', form.exchangeDate);
    append('exchangeCurrency', form.exchangeCurrency);
    append('paymentStatus', form.paymentStatus);
    // Field names read by dbSaveRequestPortCost (REQ_TO_PAY, NET_AMT,
    // BAL_OUTSTANDINGS, TTL_OUTSTANDINGS, INVOICE_AMT).
    append('reqToPay', form.requestedToPay);
    append('netAmt', totals.net.toFixed(2));
    append('balOutstandings', balance.toFixed(2));
    append('ttlOutstandings', totalPayableDisplay);
    append('invoiceAmt', form.vendorInvoiceAmount);
    append('existingUpload', existingUpload);
    append('existingUploadName', existingUploadName);

    fd.append('selApprovers', JSON.stringify(form.selApprovers || []));
    fd.append('addRows', JSON.stringify(filterLineRows(addRows)));
    fd.append('subRows', JSON.stringify(filterLineRows(subRows)));
    fd.append('adjAddRows', JSON.stringify(filterAdjRows(adjAddRows)));
    fd.append('adjSubRows', JSON.stringify(filterAdjRows(adjSubRows)));

    attachFiles.forEach((file) => {
      fd.append('attach_file', file);
    });

    return fd;
  };

  // Legacy frm1.validate rules + submitHandler cost-type check + required
  // Payment Status radio / Account Ledger select.
  const validateClient = async (status) => {
    const rateSet = parseAmount(form.exchangeRate) > 0;
    const missing = [
      [form.paymentNo, 'Payment No/Description', 'paymentNo'],
      [form.date, 'Date', 'date'],
      [form.invoiceDate, 'Invoice Date', 'invoiceDate'],
      rateSet ? [form.exchangeDate, 'X-Rate Date', 'exchangeDate'] : null,
      rateSet ? [form.exchangeCurrency, 'X-Rate to Currency', 'exchangeCurrency'] : null,
      showAccountLedger ? [form.accLCode, 'Account Ledger', 'accLCode'] : null,
      showPaymentStatus ? [form.paymentStatus, 'Payment Status', 'paymentStatus'] : null,
    ].filter(Boolean).find(([value]) => !String(value || '').trim());

    if (missing) {
      const [, label, fieldId] = missing;
      await alertThenFocus(alert, {
        title: 'Missing Information',
        message: `Please fill ${label}.`,
        confirmLabel: 'OK',
      }, fieldId);
      return false;
    }

    const costTypeMissing = [...addRows, ...subRows]
      .some((row) => parseAmount(row.amount) > 0 && !String(row.orcId || '').trim());
    if (costTypeMissing) {
      await alert({ title: 'Alert', message: 'Please Select Cost Type', confirmLabel: 'OK' });
      return false;
    }

    const isSendForApproval = Number(status) === Number(auth.sendForApprovalStatus)
      || Number(status) === 1;
    if (isSendForApproval && !(form.selApprovers || []).length) {
      await alertThenFocus(alert, {
        title: 'Missing Information',
        message: 'Please select Level 1 Approvers first.',
        confirmLabel: 'OK',
      }, 'selApprovers');
      return false;
    }
    return true;
  };

  const handleSubmit = async (status) => {
    const ok = await validateClient(status);
    if (!ok) return;

    const confirmed = await confirm({
      title: 'Confirmation',
      message: 'Are you sure you want to save this data?',
      confirmLabel: 'OK',
      cancelLabel: 'Cancel',
    });
    if (!confirmed) return;

    setSaving(true);
    setError('');
    try {
      await saveRequestPortCost(buildFormData(status));
      await alert({
        title: 'Saved',
        message: Number(status) === 0
          ? 'Payment request saved as draft.'
          : 'Payment request submitted successfully.',
        confirmLabel: 'OK',
      });
      setReloadToken((token) => token + 1);
    } catch (err) {
      setError(err.message || 'Failed to save payment request.');
    } finally {
      setSaving(false);
    }
  };

  const handleGeneratePdf = async () => {
    try {
      await downloadRequestPortCostPdf(reqId);
    } catch (err) {
      setError(err.message || 'Failed to generate PDF.');
    }
  };

  const handleApprovedPdf = async (row) => {
    try {
      await downloadRequestPortCostPdf(row.reqId);
    } catch (err) {
      setError(err.message || 'Failed to generate PDF.');
    }
  };

  const handlePaidPaymentSubmit = async (payload) => {
    await receiveRequestPortCostPayment(paidRequest.reqId, payload);
    setPaidRequest(null);
    await alert({
      title: 'Saved',
      message: 'Payment recorded successfully.',
      confirmLabel: 'OK',
    });
    setReloadToken((token) => token + 1);
  };

  const status = requestStatus;
  const hasDraft = status != null && !Number.isNaN(status);
  const editableByCreator = !hasDraft || status === 0 || status === 2;
  const showCreatorActions = auth.creator && editableByCreator;
  const showApprover1Actions = auth.approver1 && hasDraft && (status === 1 || status === 4);
  const showApprover2Actions = auth.approver2 && hasDraft && status === 3;
  const approveStatusApp1 = auth.hasApp2 ? 3 : 5;
  const reviewStatusApp2 = auth.hasApp1 ? 4 : 2;

  // Legacy shows the Payment radio only to creators and Level 2 approvers, and
  // hides Send for Approval / Submit & Approve for "TBN…" vendors.
  const showPaymentStatus = auth.creator || auth.approver2;
  const canSend = !context?.vendorIsTbn;

  const totalPayableDisplay = String(form.vendorInvoiceAmount ?? '').trim() !== ''
    ? invoiceAmount.toFixed(2)
    : '';

  const existingAttachments = useMemo(() => {
    const files = splitCsv(existingUpload);
    const names = splitCsv(existingUploadName);
    return files.map((file, index) => ({
      key: `${file}-${index}`,
      file,
      name: names[index] || file,
      url: attachmentUrl(file),
    }));
  }, [existingUpload, existingUploadName]);

  const removeExistingAttachment = (_item, index) => {
    const files = splitCsv(existingUpload);
    const names = splitCsv(existingUploadName);
    files.splice(index, 1);
    if (names.length > index) names.splice(index, 1);
    setExistingUpload(files.join(','));
    setExistingUploadName(names.join(','));
  };

  const busy = loading || saving || !context;
  const voyageLabel = context?.voyageNo || voyageNo || '';
  const exchangeCode = form.exchangeCurrency || 'USD';
  const hasRate = parseAmount(form.exchangeRate) > 0;
  const loadChips = portChips(context?.loadPorts);
  const dischargeChips = portChips(context?.dischargePorts);
  const statusLabel = hasDraft ? (STATUS_LABELS[status] || `Status ${status}`) : '';

  const roleButtons = (
    <>
      {showApprover1Actions ? (
        <>
          <Button variant="outline" label="Send for Review" onClick={() => handleSubmit(2)} disabled={busy} />
          {canSend ? (
            <Button
              variant="accent"
              icon="send"
              label="Submit & Approve"
              className={s.sendSolid}
              onClick={() => handleSubmit(approveStatusApp1)}
              disabled={busy}
            />
          ) : null}
        </>
      ) : null}
      {showApprover2Actions ? (
        <>
          <Button variant="outline" label="Send for Review" onClick={() => handleSubmit(reviewStatusApp2)} disabled={busy} />
          {canSend ? (
            <Button
              variant="accent"
              icon="send"
              label="Submit & Approve"
              className={s.sendSolid}
              onClick={() => handleSubmit(5)}
              disabled={busy}
            />
          ) : null}
        </>
      ) : null}
      {showCreatorActions ? (
        <>
          <Button variant="outline" label="Save" onClick={() => handleSubmit(0)} disabled={busy} />
          {canSend ? (
            <Button
              variant="accent"
              icon="send"
              label="Send to Approve"
              className={s.sendSolid}
              onClick={() => handleSubmit(auth.sendForApprovalStatus)}
              disabled={busy}
            />
          ) : null}
        </>
      ) : null}
    </>
  );

  return (
    <div className={`zafira-page ${fi.page}`}>
      <PageHeading voyageNo={voyageLabel} backHref={backHref} />
      <OpsVcBackHeaderActions backHref={backHref} disabled={saving} />
      {(loading || saving) ? (
        <LoadingOverlay show label={saving ? 'Saving payment…' : 'Loading payment…'} />
      ) : null}

      {context ? (
        <div className={fi.pageHead}>
          <div className={fi.pageSub}>
            <span>
              {context.nomMessage || '—'} · <b>{context.vesselName || '—'}</b>
              {context.cpDate ? <> · CP <b>{context.cpDate}</b></> : null}
            </span>
            {loadChips.map((port, i) => (
              <span key={`load-${port}`} className={fi.locChip}>{i === 0 ? `Load Port — ${port}` : port}</span>
            ))}
            {loadChips.length && dischargeChips.length ? (
              <svg className={fi.locArrow} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden>
                <path d="M5 12h14" />
                <path d="M13 6l6 6-6 6" />
              </svg>
            ) : null}
            {dischargeChips.map((port) => (
              <span key={`dis-${port}`} className={fi.locChip}>{port}</span>
            ))}
            {voyageHint ? <span className={s.voyageHint}>{voyageHint}</span> : null}
            {statusLabel ? (
              <span className={`${s.statusPill} ${status === 2 || status === 4 ? s.statusPillHold : ''}`}>
                {statusLabel}
              </span>
            ) : null}
          </div>
        </div>
      ) : null}

      {error ? <div className={fi.error}>{error}</div> : null}

      {!loading && context ? (
        <>
          <div className={s.infoCards}>
            <InfoCard
              icon="doc"
              title="Nomination"
              rows={[
                ['Nom ID', context.nomMessage || '—'],
                ['Vessel', context.vesselName || '—'],
                ['Vendor', context.vendorName || '—'],
              ]}
            />
            <InfoCard
              icon="route"
              title="Voyage"
              rows={[
                ['Voyage No', voyageLabel || '—'],
                ['CP Date', context.cpDate || '—'],
                ['Cost Type', costDesc],
              ]}
            />
            <InfoCard
              icon="money"
              title="Outstanding"
              rows={[
                ['Total Payable', <Usd key="t" value={outstandingAmount} />],
                ['Amount Paid', <Usd key="p" value={totalPaid} />],
                ['Balance', <Usd key="b" value={money2(outstandingAmount - totalPaid)} />],
              ]}
            />
          </div>

          {formLocked ? (
            <section className={fi.card}>
              {accrualLocked ? (
                <p className={s.lockNote}>
                  An approved accrual already exists for this cost, so no further payment can be raised here.
                </p>
              ) : groupLines.map((line) => (
                <p key={line.reqId} className={s.lockNote}>
                  This payment ({formatMoney(line.amount)}) is part of Group Payment{' '}
                  <Link to={groupPaymentsAppPath() + '/spot/' + line.soaId}>{line.soaNo || 'SOA ' + line.soaId}</Link>
                  {line.statusLabel ? ' (' + line.statusLabel + ')' : ''}. It is edited and approved there.
                </p>
              ))}
            </section>
          ) : (
          <>
          <PaymentCard num="1" title="Payment Details">
            <div className={fi.grid3}>
              <FormSelect
                id="accountType"
                label="Account Type"
                value={form.accountType}
                options={accountTypeOptions}
                onChange={(value) => updateField('accountType', value)}
              />
              <Field id="paymentNo" label={<RequiredLabel>Payment No / Description</RequiredLabel>} className={fi.field}>
                <input
                  id="paymentNo"
                  className={fi.input}
                  value={form.paymentNo || ''}
                  onChange={(event) => updateField('paymentNo', event.target.value)}
                />
              </Field>
              <Field id="date" label={<RequiredLabel>Date</RequiredLabel>} className={fi.field}>
                <DmyDateInput
                  id="date"
                  value={form.date || ''}
                  onChange={(value) => updateField('date', value)}
                />
              </Field>
            </div>

            <div className={`${fi.grid4} ${fi.mt14}`}>
              <ReadonlyField id="cpDateDisplay" label="CP Date" value={context.cpDate || ''} />
              <ReadonlyField id="nomMessage" label="Nom ID" value={context.nomMessage || ''} />
              <ReadonlyField id="vesselName" label="Vessel" value={context.vesselName || ''} />
              <ReadonlyField id="vendorName" label="Vendor" value={context.vendorName || ''} />
            </div>

            <div className={`${fi.grid4} ${fi.mt14}`}>
              <Field id="vendorInvoiceAmount" label="Vendor Invoice Amount" className={fi.field}>
                <input
                  id="vendorInvoiceAmount"
                  className={fi.input}
                  inputMode="decimal"
                  value={form.vendorInvoiceAmount || ''}
                  onChange={(event) => updateField('vendorInvoiceAmount', event.target.value)}
                />
              </Field>
              <Field id="invoiceDate" label="Invoice Date" className={fi.field}>
                <DmyDateInput
                  id="invoiceDate"
                  value={form.invoiceDate || ''}
                  onChange={(value) => updateField('invoiceDate', value)}
                />
              </Field>
              {showCreateBanking ? (
                <Field id="bankingId" label="Banking Details" className={fi.field}>
                  <Button
                    variant="outline"
                    icon="plus"
                    label="Create Banking Details"
                    title="Opens this vendor's bank details in a new tab; the list here updates when you come back"
                    href={createBankingHref}
                    target="_blank"
                    rel="noopener"
                  />
                </Field>
              ) : (
                <FormSelect
                  id="bankingId"
                  label={isRecover ? 'Banking Details (Company Account)' : 'Banking Details'}
                  value={effectiveBankingId}
                  options={bankingOptions}
                  placeholder="Select"
                  onChange={(value) => updateField('bankingId', value)}
                />
              )}
              <ReadonlyField id="costDesc" label="Cost Type Desc" value={costDesc} />
            </div>

            {showAccountLedger ? (
              <div className={`${fi.grid4} ${fi.mt14}`}>
                <FormSelect
                  id="accLCode"
                  label={<RequiredLabel>Account Ledger</RequiredLabel>}
                  value={form.accLCode}
                  options={[
                    { value: '', label: 'Select' },
                    ...(context.accountLedgers || []).map((row) => ({ value: row.id, label: row.name })),
                  ]}
                  onChange={(value) => updateField('accLCode', value)}
                />
              </div>
            ) : null}

            <BankingPanel
              detail={bankingDetail}
              cBankCheck={form.cBankCheck}
              onCBankCheckChange={(checked) => updateField('cBankCheck', checked)}
            />

            <div className={s.subLabel}>Account Details</div>
            <div className={fi.grid3}>
              <ReadonlyField id="totalPayable" label="Total Payable" value={totalPayableDisplay} />
              {paidLines.length ? paidLines.map((line) => (
                <ReadonlyField
                  key={line.reqId || line.paymentNo || line.label}
                  id={`amountPaid-${line.reqId || line.paymentNo}`}
                  label={`Amount Paid ${line.paymentNo || ''}`.trim()}
                  value={money2(line.amount || line.pAmt).toFixed(2)}
                />
              )) : (
                <ReadonlyField id="amountPaid" label="Amount Paid" value={totalPaid.toFixed(2)} />
              )}
              <ReadonlyField id="balanceOutstanding" label="Balance Outstanding" value={balance.toFixed(2)} />
            </div>

            <Field id="remarks" label="Remarks" className={`${fi.field} ${fi.mt14}`}>
              <textarea
                id="remarks"
                className={fi.textarea}
                placeholder="Remarks"
                value={form.remarks || ''}
                onChange={(event) => updateField('remarks', event.target.value)}
              />
            </Field>
          </PaymentCard>

          <PaymentCard num="2" title="Exchange Details">
            <div className={fi.grid3}>
              <Field id="exchangeRate" label="X-Rate" className={fi.field}>
                <input
                  id="exchangeRate"
                  className={fi.input}
                  inputMode="decimal"
                  value={form.exchangeRate || ''}
                  onChange={(event) => updateField('exchangeRate', event.target.value)}
                />
              </Field>
              <Field id="exchangeDate" label="X-Rate Date" className={fi.field}>
                <DmyDateInput
                  id="exchangeDate"
                  value={form.exchangeDate || ''}
                  onChange={(value) => updateField('exchangeDate', value)}
                />
              </Field>
              <FormSelect
                id="exchangeCurrency"
                label="X-Rate to Currency"
                value={form.exchangeCurrency}
                options={currencyOptions}
                onChange={(value) => updateField('exchangeCurrency', value)}
              />
            </div>
          </PaymentCard>

          <PaymentCard num="3" title="Adjustments">
            <div className={fi.adjTwoCol}>
              <div className={fi.adjSide}>
                <AdjustmentSection
                  tag="add"
                  title="Add Adjustment"
                  rows={adjAddRows}
                  orcOptions={orcOptions}
                  fixtureOptions={fixtureOptions}
                  vesselOptions={vesselOptions}
                  adjustment
                  onFixtureChange={(lineId, fixtureNo) => onAdjFixtureChange(adjAddRows, setAdjAddRows, lineId, fixtureNo)}
                  onAdd={() => addLine(adjAddRows, setAdjAddRows, EMPTY_ADJ_LINE)}
                  onRemove={(lineId) => removeLine(adjAddRows, setAdjAddRows, lineId, EMPTY_ADJ_LINE)}
                  onUpdate={(lineId, patch) => updateLine(adjAddRows, setAdjAddRows, lineId, patch)}
                />
                <AdjustmentSection
                  tag="add"
                  title="Other Add"
                  rows={addRows}
                  orcOptions={orcOptions}
                  onAdd={() => addLine(addRows, setAddRows)}
                  onRemove={(lineId) => removeLine(addRows, setAddRows, lineId)}
                  onUpdate={(lineId, patch) => updateLine(addRows, setAddRows, lineId, patch)}
                />
              </div>

              <div className={fi.adjDivider} />

              <div className={fi.adjSide}>
                <AdjustmentSection
                  tag="less"
                  title="Less Adjustment"
                  rows={adjSubRows}
                  orcOptions={orcOptions}
                  fixtureOptions={fixtureOptions}
                  vesselOptions={vesselOptions}
                  adjustment
                  onFixtureChange={(lineId, fixtureNo) => onAdjFixtureChange(adjSubRows, setAdjSubRows, lineId, fixtureNo)}
                  onAdd={() => addLine(adjSubRows, setAdjSubRows, EMPTY_ADJ_LINE)}
                  onRemove={(lineId) => removeLine(adjSubRows, setAdjSubRows, lineId, EMPTY_ADJ_LINE)}
                  onUpdate={(lineId, patch) => updateLine(adjSubRows, setAdjSubRows, lineId, patch)}
                />
                <AdjustmentSection
                  tag="less"
                  title="Other Less"
                  rows={subRows}
                  orcOptions={orcOptions}
                  onAdd={() => addLine(subRows, setSubRows)}
                  onRemove={(lineId) => removeLine(subRows, setSubRows, lineId)}
                  onUpdate={(lineId, patch) => updateLine(subRows, setSubRows, lineId, patch)}
                />
              </div>
            </div>
          </PaymentCard>

          {/* Freight Invoice pattern: the title scrolls with the page; the tiles
              dock to the bottom of the viewport until their section is reached. */}
          <div ref={summaryHeadRef} className={fi.payableSummaryInPlaceHead}>
            <span className={fi.cardNum}>4</span>
            <div className={fi.cardTitle}>Payables</div>
          </div>
          <section
            ref={summaryRef}
            className={[
              fi.card,
              fi.stickyPayableSummary,
              s.payablesNoDockPhone,
              summaryStuck ? fi.stickyPayableSummaryStuck : '',
            ].filter(Boolean).join(' ')}
          >
            <div className={fi.summaryTiles}>
              <div className={`${fi.summaryTile} ${fi.tileNavy}`}>
                <div className={fi.stLabel}>Net Payable</div>
                <div className={fi.stValue}>
                  {formatMoney(totals.net)}
                  {' '}<span className={s.curCode}>USD</span>
                </div>
              </div>
              <label
                className={`${fi.summaryTile} ${s.tileInput}`}
                htmlFor="requestedToPay"
                data-field="requestedToPay"
              >
                <div className={`${fi.stLabel} ${s.stLabelInput}`}>
                  <RequiredLabel>Requested to Pay / Recover</RequiredLabel>
                </div>
                <input
                  id="requestedToPay"
                  className={s.stInput}
                  inputMode="decimal"
                  value={form.requestedToPay || ''}
                  onChange={(event) => updateField('requestedToPay', event.target.value)}
                />
              </label>
              <div className={`${fi.summaryTile} ${fi.tileGrey}`}>
                <div className={fi.stLabel}>X-Rate to Currency</div>
                <div className={fi.stValue}>
                  {hasRate ? formatMoney(totals.exchanged) : '—'}
                  {hasRate ? <>{' '}<span className={s.curCode}>{exchangeCode}</span></> : null}
                </div>
              </div>
            </div>
          </section>

          <PaymentCard num="5" title="Documents & Approval">
            <AttachmentDropzone
              files={attachFiles}
              onAddFiles={(added) => setAttachFiles((current) => [...current, ...added])}
              onRemoveFile={(index) => setAttachFiles((current) => current.filter((_, i) => i !== index))}
              existing={existingAttachments}
              onRemoveExisting={removeExistingAttachment}
            />

            <div className={s.statusApproverRow}>
              {showPaymentStatus ? (
              <div className={fi.field} data-field="paymentStatus" id="paymentStatus">
                <span className={fi.fieldLabel}>Payment Status</span>
                <div className={`${fi.statusToggle} ${form.paymentStatus === 'payment_hold' ? fi.statusHold : ''}`}>
                  {form.paymentStatus ? <div className={`${fi.stThumb} ${s.thumbBlue}`} /> : null}
                  <button
                    type="button"
                    className={`${fi.stOpt} ${form.paymentStatus === 'payment_payable' ? fi.stActive : ''}`}
                    aria-pressed={form.paymentStatus === 'payment_payable'}
                    onClick={() => updateField('paymentStatus', 'payment_payable')}
                  >
                    Payable
                  </button>
                  <button
                    type="button"
                    className={`${fi.stOpt} ${form.paymentStatus === 'payment_hold' ? fi.stActive : ''}`}
                    aria-pressed={form.paymentStatus === 'payment_hold'}
                    title="Payment Hold (Accrual)"
                    onClick={() => updateField('paymentStatus', 'payment_hold')}
                  >
                    On Hold
                  </button>
                </div>
              </div>
              ) : <div />}
              <div className={`${fi.field} ${s.approverField}`} data-field="selApprovers" id="selApprovers">
                <span className={fi.fieldLabel}>Choose Approver</span>
                <CountryMultiSelect
                  options={context.approvers || []}
                  value={form.selApprovers || []}
                  onChange={(value) => updateField('selApprovers', value)}
                  placeholder="Choose Approver..."
                  searchPlaceholder="Search approver…"
                />
              </div>
            </div>

            <div className={s.actionSplit}>
              <Button variant="outline" label="Back" href={backHref} disabled={saving} />
              <div className={s.actionRight}>
                {reqId ? (
                  <Button
                    variant="outline"
                    label="Generate PDF"
                    onClick={handleGeneratePdf}
                    disabled={loading || saving}
                  />
                ) : null}
                {roleButtons}
              </div>
            </div>
          </PaymentCard>
          </>
          )}

          <PaidPaymentsCard
            num={formLocked ? '1' : '6'}
            rows={context.existingRequests || []}
            onPaidPayment={setPaidRequest}
            onPdf={handleApprovedPdf}
          />
        </>
      ) : null}

      {paidRequest ? (
        <PaidPaymentModal
          request={paidRequest}
          canPay={auth.canPay}
          costDesc={context?.costDesc || name}
          onClose={() => setPaidRequest(null)}
          onSubmit={handlePaidPaymentSubmit}
        />
      ) : null}
    </div>
  );
}
