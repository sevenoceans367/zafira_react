import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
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
import { appPath } from '@bainbridge/shared-routing';
import { notifyRecentWorkUpdated } from '../../../services/recentWork.js';
import { OTHER_INVOICE_PROFILES } from './otherInvoiceProfiles.js';
import CountryMultiSelect from '../masters/port-cost-type/CountryMultiSelect.jsx';
import OpsTcOtherInvoiceView from './OpsTcOtherInvoiceView.jsx';
import styles from './OpsVcOtherInvoicePage.module.css';

const EMPTY_LINE = () => ({
  id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
  description: '',
  amount: '',
  costType: '',
});

const EMPTY_ADJ = () => ({
  id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
  costType: '',
  fixtureNo: '',
  vessel: '',
  description: '',
  amount: '',
});

function todayDmy() {
  const d = new Date();
  return `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
}

function parseAmount(value) {
  const n = Number(String(value ?? '').replace(/,/g, '').trim());
  return Number.isFinite(n) ? n : 0;
}

function money2(value) {
  return Number(parseAmount(value).toFixed(2));
}

/**
 * Legacy getSelectedVessel (options.php:3746): the Vessel list holds only the chosen fixture's
 * vessel, already selected. A saved vessel that no longer matches stays listed so it still shows.
 */
function fixtureVesselOptions(row, fixtureOptions, vesselOptions) {
  const fixture = fixtureOptions.find((o) => o.value === row.fixtureNo);
  const out = fixture?.vesselId ? [{ value: fixture.vesselId, label: fixture.vesselName || fixture.vesselId }] : [];
  if (row.vessel && !out.some((o) => o.value === row.vessel)) {
    out.push(vesselOptions.find((o) => o.value === row.vessel) || { value: row.vessel, label: row.vessel });
  }
  return out;
}

function strOrEmpty(value) {
  if (value == null) return '';
  return String(value).trim();
}

function withClientIds(rows, factory) {
  if (!Array.isArray(rows) || !rows.length) return [factory()];
  return rows.map((row) => ({
    ...factory(),
    ...row,
    id: row.id || `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    description: strOrEmpty(row.description),
    // Legacy-saved blank rows (amount 0, no text) render as empty rows.
    amount: row.amount == null || row.amount === '' || (Number(row.amount) === 0 && !row.description) ? '' : String(row.amount),
    costType: strOrEmpty(row.costType),
    fixtureNo: strOrEmpty(row.fixtureNo),
    vessel: strOrEmpty(row.vessel),
  }));
}

function NativeSelect({ value, options, onChange, label }) {
  return (
    <select
      className={styles.input}
      aria-label={label}
      value={value || ''}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">----Select From List----</option>
      {options.map((option, index) => (
        <option key={`${index}-${option.value}`} value={option.value}>{option.label}</option>
      ))}
    </select>
  );
}

function FormSelect({ id, label, value, options, onChange, required = false }) {
  return (
    <Field id={id} label={required ? `${label} *` : label}>
      <div className={styles.cardSelect}>
        <CardSelect
          value={value || ''}
          options={options}
          placeholder="----Select From List----"
          ariaLabel={label}
          align="start"
          onChange={onChange}
        />
      </div>
    </Field>
  );
}

function BankingPanel({ detail, cBankCheck, onCBankCheckChange, legacyCorrespondent = false }) {
  if (!detail) return null;
  // TC (otherinvoicetc.php:1400-1419): correspondent rows always shown under a plain heading, no IFSC.
  const showCorr = legacyCorrespondent || cBankCheck;
  return (
    <div className={styles.bankPanel}>
      <table>
        <tbody>
          <tr><td>Address</td><td>{detail.address || '—'}</td></tr>
          <tr><td>Beneficiary A/C No.</td><td>{detail.accountNo || '—'}</td></tr>
          <tr><td>Beneficiary Bank</td><td>{detail.bank || detail.name || '—'}</td></tr>
          <tr><td>Beneficiary Bank Address</td><td>{detail.bankAddress || '—'}</td></tr>
          <tr><td>Beneficiary Bank Swift Code</td><td>{detail.swiftCode || '—'}</td></tr>
          <tr><td>IBAN No.</td><td>{detail.ibanNo || '—'}</td></tr>
          <tr><td>FED ABA</td><td>{detail.fedAba || '—'}</td></tr>
          <tr className={styles.corrHead}>
            <td colSpan={2}>
              {legacyCorrespondent ? 'CORRESPONDENT DETAILS' : (
              <label className={styles.corrCheck}>
                <input
                  type="checkbox"
                  checked={Boolean(cBankCheck)}
                  onChange={(event) => onCBankCheckChange?.(event.target.checked)}
                />
                CORRESPONDENT DETAILS
              </label>
              )}
            </td>
          </tr>
          {showCorr ? (
            <>
              <tr><td>Correspondent Bank Name</td><td>{detail.correspondentBankName || '—'}</td></tr>
              <tr><td>Correspondent Bank Address</td><td>{detail.correspondentBankAddress || '—'}</td></tr>
              <tr><td>Account Number</td><td>{detail.correspondentAccountNo || '—'}</td></tr>
              <tr><td>Swift Code</td><td>{detail.correspondentSwiftCode || '—'}</td></tr>
              {!legacyCorrespondent && detail.ifsc ? <tr><td>IFSC</td><td>{detail.ifsc}</td></tr> : null}
            </>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

function ChecklistSection({ title, rows, onToggle }) {
  if (!rows?.length) return null;
  return (
    <div className={styles.section}>
      <h3 className={styles.sectionTitle}>{title}</h3>
      <div className={styles.sectionBody}>
        <ul className={styles.checklist}>
          {rows.map((row) => {
            const key = row.id ?? row.randomId ?? `${row.port}-${row.portId}`;
            const label = row.portLabel || row.identityId || row.port || '—';
            return (
              <li key={key} className={styles.checklistItem}>
                <label className={styles.checklistMain}>
                  <input
                    type="checkbox"
                    checked={Boolean(row.checked)}
                    disabled={Boolean(row.disabled)}
                    onChange={() => onToggle(key)}
                  />
                  <span>{label}</span>
                </label>
                <span />
                <input
                  className={styles.input}
                  readOnly
                  value={money2(row.amount).toFixed(2)}
                  aria-label={`${label} amount`}
                />
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

function PaymentModal({ invoice, onClose, onSubmit, receipt = false }) {
  // Receipt mode (TC): Amount is the invoice total, "Payment Received" is the running total
  // received so far and can be entered again; date and remarks are required.
  const [amount, setAmount] = useState(receipt ? (invoice?.pAmt || '') : (invoice?.amount || ''));
  const [paymentDate, setPaymentDate] = useState(receipt ? (invoice?.pDate || todayDmy()) : '');
  const [remarks, setRemarks] = useState(receipt ? (invoice?.remarks || '') : '');
  // Saved attachments stay unless removed; Submit always sends the kept list, so a payment
  // entry no longer blanks ATTACHMENTS (Legacy options.php:28079-28150 keeps them with links).
  const [kept, setKept] = useState(() => {
    const names = strOrEmpty(invoice?.attachmentsName).split(',');
    return strOrEmpty(invoice?.attachments).split(',').map((f, i) => ({ file: f.trim(), name: (names[i] || '').trim() || f.trim() }))
      .filter((a) => a.file);
  });
  const [files, setFiles] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const fd = new FormData();
      fd.append('amount', amount);
      fd.append('paymentDate', paymentDate);
      fd.append('remarks', remarks);
      fd.append('existingUpload', kept.map((a) => a.file).join(','));
      fd.append('existingUploadName', kept.map((a) => a.name).join(','));
      files.forEach((file) => fd.append('mul_file', file));
      await onSubmit(fd);
    } catch (err) {
      setError(err.message || 'Failed to record payment.');
      setSaving(false);
    }
  };

  return (
    <div className={styles.modalBackdrop} role="presentation" onClick={onClose}>
      <div
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-label="Payment received"
        onClick={(event) => event.stopPropagation()}
      >
        <h4 className={styles.modalTitle}>
          Payment Received — {invoice?.invoiceNo || invoice?.invoiceId}
        </h4>
        {error ? <div className={styles.modalError}>{error}</div> : null}
        <form onSubmit={handleSubmit}>
          {receipt ? (
            <div className={styles.modalField}>
              <label htmlFor="oiInvoiceAmount">Amount</label>
              <input id="oiInvoiceAmount" value={money2(invoice?.amount).toFixed(2)} readOnly />
            </div>
          ) : null}
          <div className={styles.modalField}>
            <label htmlFor="oiPaymentAmount">{receipt ? 'Payment Received' : 'Amount'}</label>
            <input
              id="oiPaymentAmount"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              inputMode="decimal"
              required
            />
          </div>
          <div className={styles.modalField}>
            <label htmlFor="oiPaymentDate">Payment Date</label>
            <DmyDateInput
              id="oiPaymentDate"
              value={paymentDate}
              onChange={setPaymentDate}
              required
            />
          </div>
          <div className={styles.modalField}>
            <label htmlFor="oiPaymentRemarks">Remarks</label>
            <textarea
              id="oiPaymentRemarks"
              rows={3}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              required={receipt}
            />
          </div>
          <div className={styles.modalField}>
            <label htmlFor="oiPaymentFiles">Attachments</label>
            {kept.map((a, i) => (
              <div key={`${a.file}-${i}`} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <a href={`/api/attachment/${encodeURIComponent(a.file)}`} target="_blank" rel="noreferrer">{a.name}</a>
                <RowDelButton onClick={() => setKept((list) => list.filter((_, j) => j !== i))} aria-label={`Remove attachment ${a.name}`} />
              </div>
            ))}
            <input id="oiPaymentFiles" type="file" multiple onChange={(e) => setFiles(Array.from(e.target.files || []))} />
          </div>
          <div className={styles.modalActions}>
            <Button type="button" variant="outline" label="Cancel" onClick={onClose} />
            <Button type="submit" variant="primary" label={saving ? 'Saving…' : 'Submit'} disabled={saving} />
          </div>
        </form>
      </div>
    </div>
  );
}

function LineSection({ title, rows, onAdd, onRemove, onUpdate, costOptions = null }) {
  return (
    <div className={styles.section}>
      <h3 className={styles.sectionTitle}>{title}</h3>
      <div className={styles.sectionBody}>
        <table className={styles.linesTable}>
          <thead>
            <tr>
              <th style={{ width: 36 }} />
              {costOptions ? <th style={{ width: '24%' }}>Cost type</th> : null}
              <th>Description</th>
              <th style={{ width: '18%' }}>Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>
                  <RowDelButton
                    onClick={() => onRemove(row.id)}
                    aria-label={`Remove ${title} row`}
                  />
                </td>
                {costOptions ? (
                  <td>
                    <NativeSelect
                      label={`${title} cost type`}
                      value={row.costType}
                      options={costOptions}
                      onChange={(value) => onUpdate(row.id, { costType: value })}
                    />
                  </td>
                ) : null}
                <td>
                  <textarea
                    className={styles.textarea}
                    rows={2}
                    value={row.description}
                    onChange={(event) => onUpdate(row.id, { description: event.target.value })}
                    placeholder="Description..."
                  />
                </td>
                <td>
                  <input
                    className={styles.input}
                    value={row.amount}
                    onChange={(event) => onUpdate(row.id, { amount: event.target.value })}
                    placeholder="Amount"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className={styles.lineActions}>
          <RowAddButton label="Add row" onClick={onAdd} />
        </div>
      </div>
    </div>
  );
}

function AdjSection({
  title, rows, costOptions, fixtureOptions, vesselOptions, onAdd, onRemove, onUpdate,
}) {
  return (
    <div className={styles.section}>
      <h3 className={styles.sectionTitle}>{title}</h3>
      <div className={styles.sectionBody}>
        <table className={styles.linesTable}>
          <thead>
            <tr>
              <th style={{ width: 36 }} />
              <th>Cost type</th>
              <th>Fixture no</th>
              <th>Vessel</th>
              <th style={{ width: '16%' }}>Description</th>
              <th style={{ width: '16%' }}>Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>
                  <RowDelButton onClick={() => onRemove(row.id)} aria-label={`Remove ${title} row`} />
                </td>
                <td>
                  <NativeSelect
                    label={`${title} cost type`}
                    value={row.costType}
                    options={costOptions}
                    onChange={(value) => onUpdate(row.id, { costType: value })}
                  />
                </td>
                <td>
                  <NativeSelect
                    label={`${title} fixture no`}
                    value={row.fixtureNo}
                    options={fixtureOptions}
                    onChange={(value) => onUpdate(row.id, {
                      fixtureNo: value,
                      vessel: fixtureOptions.find((o) => o.value === value)?.vesselId || '',
                    })}
                  />
                </td>
                <td>
                  <NativeSelect
                    label={`${title} vessel`}
                    value={row.vessel}
                    options={fixtureVesselOptions(row, fixtureOptions, vesselOptions)}
                    onChange={(value) => onUpdate(row.id, { vessel: value })}
                  />
                </td>
                <td>
                  <textarea
                    className={styles.textarea}
                    rows={2}
                    value={row.description}
                    onChange={(event) => onUpdate(row.id, { description: event.target.value })}
                    placeholder="Description..."
                  />
                </td>
                <td>
                  <input
                    className={styles.input}
                    value={row.amount}
                    onChange={(event) => onUpdate(row.id, { amount: event.target.value })}
                    placeholder="Amount"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className={styles.lineActions}>
          <RowAddButton label="Add row" onClick={onAdd} />
        </div>
      </div>
    </div>
  );
}

/**
 * React port of PHP invoice_others.php (Demurrage Invoice/Payment + Other Income Invoice).
 */
export default function OpsVcOtherInvoicePage({ profile = 'spot' }) {
  const alert = useAlert();
  const confirm = useConfirm();
  const [searchParams] = useSearchParams();

  const cfg = OTHER_INVOICE_PROFILES[profile] || OTHER_INVOICE_PROFILES.spot;
  const sec = cfg.sections;
  const urlContext = useMemo(() => cfg.readContext(searchParams), [cfg, searchParams]);
  const {
    id = '', name = '', amountTitle = '', page = '1', portType = '', randomId = '', portId = '',
  } = urlContext;

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [context, setContext] = useState(null);
  const [form, setForm] = useState({});
  const [invoiceId, setInvoiceId] = useState('');
  const [invoiceStatus, setInvoiceStatus] = useState(null);
  const [addRows, setAddRows] = useState([EMPTY_LINE()]);
  const [subRows, setSubRows] = useState([EMPTY_LINE()]);
  const [addAdjRows, setAddAdjRows] = useState([EMPTY_ADJ()]);
  const [lessAdjRows, setLessAdjRows] = useState([EMPTY_ADJ()]);
  const [demRows, setDemRows] = useState([]);
  const [otherIncomeRows, setOtherIncomeRows] = useState([]);
  const [attachFiles, setAttachFiles] = useState([]);
  const [existingUpload, setExistingUpload] = useState('');
  const [existingUploadName, setExistingUploadName] = useState('');
  const [bankingDetail, setBankingDetail] = useState(null);
  const [cBankCheck, setCBankCheck] = useState(false);
  const [paymentInvoice, setPaymentInvoice] = useState(null);
  const [reloadToken, setReloadToken] = useState(0);

  const backHref = useMemo(
    () => appPath(cfg.backHref(context, urlContext)),
    [cfg, context, urlContext],
  );

  const costOptions = useMemo(
    () => (context?.orcOptions || []).map((row) => ({ value: row.id, label: row.name })),
    [context?.orcOptions],
  );
  const fixtureOptions = useMemo(
    () => (context?.fixtures || []).map((row) => ({
      value: row.id, label: row.name, vesselId: row.vesselId, vesselName: row.vesselName,
    })),
    [context?.fixtures],
  );
  const vesselOptions = useMemo(
    () => (context?.vessels || []).map((row) => ({ value: row.id, label: row.name })),
    [context?.vessels],
  );

  const ownerOptions = useMemo(
    () => (context?.owners || []).map((row) => ({ value: row.id, label: row.name })),
    [context?.owners],
  );
  const invTypeOptions = useMemo(
    () => (context?.invTypes || [
      { id: 'Interim', name: 'Interim' },
      { id: 'Final', name: 'Final' },
    ]).map((row) => ({ value: row.id, label: row.name })),
    [context?.invTypes],
  );
  const currencyOptions = useMemo(
    () => (context?.currencies || []).map((row) => ({ value: row.id, label: row.name })),
    [context?.currencies],
  );

  const netForBanking = useMemo(() => {
    const gross = parseAmount(form.grossAmt);
    const club = [...demRows, ...otherIncomeRows]
      .filter((row) => row.checked)
      .reduce((sum, row) => sum + parseAmount(row.amount), 0);
    const sum = (rows) => rows.reduce((total, row) => total + parseAmount(row.amount), 0);
    return money2(gross + club + sum(addRows) + sum(addAdjRows) - sum(subRows) - sum(lessAdjRows));
  }, [form.grossAmt, demRows, otherIncomeRows, addRows, subRows, addAdjRows, lessAdjRows]);

  const bankingOptions = useMemo(() => {
    const useVendor = sec.vendorBank && netForBanking < 0 && (context?.vendorBanking || []).length;
    const source = useVendor ? (context?.vendorBanking || []) : (context?.bankingDetails || []);
    return [
      { value: '', label: '----Select From List----' },
      ...source.map((row) => ({
        value: String(row.id),
        label: row.name || String(row.id),
      })),
    ];
  }, [context?.bankingDetails, context?.vendorBanking, netForBanking, sec.vendorBank]);

  const auth = useMemo(() => {
    const fromCtx = context?.auth || {};
    return {
      creator: Boolean(fromCtx.creator ?? true),
      approver1: Boolean(fromCtx.approver1),
      approver2: Boolean(fromCtx.approver2),
      isMgmtUser: Boolean(fromCtx.isMgmtUser),
      sendForApprovalStatus: Number(
        fromCtx.sendForApprovalStatus
          ?? context?.sendForApprovalStatus
          ?? 1,
      ),
      hasApp1: Boolean(fromCtx.hasApp1 ?? true),
      hasApp2: Boolean(fromCtx.hasApp2),
    };
  }, [context]);

  const totals = useMemo(() => {
    const gross = parseAmount(form.grossAmt);
    const clubTotal = [...demRows, ...otherIncomeRows]
      .filter((row) => row.checked)
      .reduce((sum, row) => sum + parseAmount(row.amount), 0);
    const sum = (rows) => rows.reduce((total, row) => total + parseAmount(row.amount), 0);
    // TC (otherinvoicetc.php getFullClaculation) rounds each subtotal; Spot rounds once, at the net.
    const subtotal = cfg.roundSubtotals ? money2 : (value) => value;
    const addTotal = subtotal(sum(addRows)) + subtotal(sum(addAdjRows));
    const subTotal = subtotal(sum(subRows)) + subtotal(sum(lessAdjRows));
    const rawNet = gross + clubTotal + addTotal - subTotal;
    const netPayable = money2(rawNet);
    // TC: tax on the unrounded final amount, payable rounded once (otc:599-640).
    const taxBase = cfg.legacyTax ? rawNet : netPayable;
    const taxOf = (pct) => (taxBase * parseAmount(pct)) / 100;
    // TC: an IGST rate wins over SGST/CGST (otc:346-368), also for drafts saved with both.
    const igstWins = cfg.legacyTax && parseAmount(form.igstPercent) > 0;
    const sgstRaw = igstWins ? 0 : taxOf(form.sgstPercent);
    const cgstRaw = igstWins ? 0 : taxOf(form.cgstPercent);
    const igstRaw = taxOf(form.igstPercent);
    const vatRaw = taxOf(form.vatPercent);
    const sgstAmount = money2(sgstRaw);
    const cgstAmount = money2(cgstRaw);
    const igstAmount = money2(igstRaw);
    const vatAmount = money2(vatRaw);

    let netPayableTax = netPayable;
    if (String(form.taxApplicable) === '1') {
      if (String(form.gstVat) === '1') {
        netPayableTax = cfg.legacyTax
          ? money2(rawNet + sgstRaw + cgstRaw + igstRaw)
          : money2(netPayable + sgstAmount + cgstAmount + igstAmount);
      } else {
        netPayableTax = cfg.legacyTax ? money2(rawNet + vatRaw) : money2(netPayable + vatAmount);
      }
    }

    const exchangeRate = parseAmount(form.exchangeRate);
    const exchanged = exchangeRate > 0 ? money2(netPayableTax * exchangeRate) : 0;

    return {
      clubTotal,
      netPayable,
      sgstAmount,
      cgstAmount,
      igstAmount,
      vatAmount,
      netPayableTax,
      exchanged,
    };
  }, [
    cfg.roundSubtotals,
    cfg.legacyTax,
    form.grossAmt,
    form.taxApplicable,
    form.gstVat,
    form.sgstPercent,
    form.cgstPercent,
    form.igstPercent,
    form.vatPercent,
    form.exchangeRate,
    addRows,
    subRows,
    addAdjRows,
    lessAdjRows,
    demRows,
    otherIncomeRows,
  ]);

  const applyContext = useCallback((data) => {
    setContext(data);
    const current = data.currentRequest || data.currentInvoice || null;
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

    setForm({
      shipOwner: strOrEmpty(prefill.shipOwner),
      invType: strOrEmpty(prefill.invType),
      manualVendorName: strOrEmpty(prefill.manualVendorName),
      invoiceNo: strOrEmpty(prefill.invoiceNo),
      invoiceDate: strOrEmpty(prefill.invoiceDate),
      dueDate: strOrEmpty(prefill.dueDate),
      cpDate: strOrEmpty(prefill.cpDate),
      exchangeCurrency: strOrEmpty(prefill.exchangeCurrency),
      exchangeRate: strOrEmpty(prefill.exchangeRate),
      exchangeDate: strOrEmpty(prefill.exchangeDate),
      paymentTerms: strOrEmpty(prefill.paymentTerms),
      remarks: strOrEmpty(prefill.remarks),
      atten: strOrEmpty(prefill.atten),
      grossAmt: strOrEmpty(prefill.grossAmt),
      taxApplicable: strOrEmpty(prefill.taxApplicable ?? '2'),
      gstVat: strOrEmpty(prefill.gstVat ?? '1'),
      // TC: Legacy runs readonlytextbox on load (otc:338), so an IGST rate clears SGST/CGST.
      sgstPercent: cfg.legacyTax && parseAmount(prefill.igstPercent) > 0 ? '0' : strOrEmpty(prefill.sgstPercent),
      cgstPercent: cfg.legacyTax && parseAmount(prefill.igstPercent) > 0 ? '0' : strOrEmpty(prefill.cgstPercent),
      igstPercent: strOrEmpty(prefill.igstPercent),
      vatPercent: strOrEmpty(prefill.vatPercent),
      paymentStatus: strOrEmpty(prefill.paymentStatus || 'payment_payable'),
      nob: strOrEmpty(prefill.nob),
      selApprovers: Array.isArray(prefill.selApprovers)
        ? prefill.selApprovers.map(String)
        : [],
    });

    setInvoiceId(strOrEmpty(current?.invoiceId));
    setInvoiceStatus(current?.status != null ? Number(current.status) : null);
    setExistingUpload(strOrEmpty(current?.upload || current?.existingUpload || defaults.upload));
    setExistingUploadName(strOrEmpty(current?.uploadName || current?.existingUploadName || defaults.uploadName));
    setAttachFiles([]);
    setBankingDetail(null);
    setCBankCheck(false);

    setAddRows(withClientIds(current?.addRows, EMPTY_LINE));
    setSubRows(withClientIds(current?.subRows, EMPTY_LINE));
    setAddAdjRows(withClientIds(current?.addAdjRows, EMPTY_ADJ));
    setLessAdjRows(withClientIds(current?.lessAdjRows, EMPTY_ADJ));

    setDemRows((data.demurrageClubRows || []).map((row, index) => ({
      ...row,
      id: String(row.id ?? `dem-${index}`),
      checked: Boolean(row.checked),
      amount: row.amount ?? 0,
    })));
    setOtherIncomeRows((data.otherIncomeClubRows || []).map((row, index) => ({
      ...row,
      id: String(row.id ?? `oi-${index}`),
      checked: Boolean(row.checked),
      amount: row.amount ?? 0,
    })));
  }, [cfg.legacyTax]);

  useEffect(() => {
    if (!cfg.isReady(urlContext)) {
      setError(cfg.missingMessage);
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError('');
      try {
        const data = await cfg.fetchForm(cfg.formParams(urlContext));
        if (cancelled) return;
        applyContext(data);
      } catch (err) {
        if (!cancelled) {
          setContext(null);
          setError(err.message || 'Failed to load other invoice form.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [cfg, urlContext, reloadToken, applyContext]);

  useEffect(() => {
    const bdId = form.nob;
    if (!bdId) {
      setBankingDetail(null);
      return;
    }
    const vendorHit = (context?.vendorBanking || []).find((row) => String(row.id) === String(bdId));
    if (sec.vendorBank && vendorHit && netForBanking < 0) {
      setBankingDetail(vendorHit);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const detail = await cfg.banking(bdId);
        if (!cancelled) setBankingDetail(detail);
      } catch {
        if (!cancelled) setBankingDetail(null);
      }
    })();
    return () => { cancelled = true; };
  }, [cfg, sec.vendorBank, form.nob, context?.vendorBanking, netForBanking]);

  const updateField = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  // TC (otc:346-368 readonlytextbox): an IGST rate zeroes and locks SGST/CGST; an SGST or
  // CGST rate zeroes and locks IGST.
  const updateGst = (key, value) => {
    if (!cfg.legacyTax) { updateField(key, value); return; }
    setForm((current) => {
      const next = { ...current, [key]: value };
      if (parseAmount(next.igstPercent) > 0) return { ...next, sgstPercent: '0', cgstPercent: '0' };
      if (parseAmount(next.sgstPercent) > 0 || parseAmount(next.cgstPercent) > 0) return { ...next, igstPercent: '0' };
      return next;
    });
  };
  const sgstCgstLocked = Boolean(cfg.legacyTax) && parseAmount(form.igstPercent) > 0;
  const igstLocked = Boolean(cfg.legacyTax) && !sgstCgstLocked
    && (parseAmount(form.sgstPercent) > 0 || parseAmount(form.cgstPercent) > 0);

  const updateLine = (rows, setRows, lineId, patch) => {
    setRows(rows.map((row) => (row.id === lineId ? { ...row, ...patch } : row)));
  };

  const addLine = (rows, setRows, factory = EMPTY_LINE) => {
    const last = rows[rows.length - 1];
    if (last && !String(last.description || '').trim() && !String(last.amount || '').trim()) {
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

  const toggleChecklist = (setter) => (rowId) => {
    setter((rows) => rows.map((row) => (
      String(row.id) === String(rowId) ? { ...row, checked: !row.checked } : row
    )));
  };

  const filterLineRows = (rows) => rows
    .filter((row) => String(row.description || '').trim() || String(row.amount || '').trim())
    .map((row) => ({
      description: row.description,
      amount: row.amount,
      costType: row.costType,
    }));

  const filterAdjRows = (rows) => rows
    .filter((row) => String(row.description || '').trim() || String(row.amount || '').trim())
    .map(({ costType, fixtureNo, vessel, description, amount }) => ({
      costType, fixtureNo, vessel, description, amount,
    }));

  const buildFormData = (status) => {
    const fd = new FormData();
    const append = (key, value) => {
      if (value == null) return;
      fd.append(key, typeof value === 'boolean' ? (value ? '1' : '0') : String(value));
    };

    append('id', id);
    append('comId', context.comId);
    append('fcaId', context.fcaId);
    append('vendorId', context.vendorId);
    append('invType', form.invType || 'Interim');
    append('pType', context.pType || name);
    append('name', context.pType || name);
    append('amountTitle', context.amountTitle || amountTitle);
    append('page', page);
    append('portType', context.portType || portType);
    append('randomId', context.randomId || randomId);
    append('shortDesc', context.shortDesc);
    append('portId', context.portId || portId);
    append('cpDate', form.cpDate || context.cpDate);
    append('status', status);
    if (invoiceId) append('invoiceId', invoiceId);
    if (form.invoiceNo) append('draftInvoiceNo', form.invoiceNo);

    append('shipOwner', form.shipOwner);
    append('manualVendorName', form.manualVendorName);
    append('invoiceNo', form.invoiceNo);
    append('invoiceDate', form.invoiceDate);
    append('dueDate', form.dueDate);
    append('exchangeCurrency', form.exchangeCurrency);
    append('exchangeRate', form.exchangeRate);
    append('exchangeDate', form.exchangeDate);
    append('paymentTerms', form.paymentTerms);
    append('remarks', form.remarks);
    append('atten', form.atten);
    append('grossAmt', form.grossAmt);
    append('taxApplicable', form.taxApplicable);
    append('gstVat', form.gstVat);
    append('sgstPercent', form.sgstPercent);
    append('cgstPercent', form.cgstPercent);
    append('igstPercent', form.igstPercent);
    append('vatPercent', form.vatPercent);
    append('netPayable', totals.netPayable);
    append('netPayableTax', totals.netPayableTax);
    append('paymentStatus', form.paymentStatus);
    append('nob', form.nob);
    append('existingUpload', existingUpload);
    append('existingUploadName', existingUploadName);

    fd.append('selApprovers', JSON.stringify(form.selApprovers || []));
    fd.append('addRows', JSON.stringify(filterLineRows(addRows)));
    fd.append('subRows', JSON.stringify(filterLineRows(subRows)));
    if (sec.adjustments) {
      fd.append('adjAddRows', JSON.stringify(filterAdjRows(addAdjRows)));
      fd.append('adjSubRows', JSON.stringify(filterAdjRows(lessAdjRows)));
    }
    fd.append('demurrageClubRows', JSON.stringify(
      demRows.filter((row) => row.checked).map((row) => ({
        id: row.id,
        port: row.port,
        portId: row.portId,
        portLabel: row.portLabel,
        randomId: row.randomId,
        vendorId: row.vendorId,
        amount: row.amount,
        checked: true,
      })),
    ));
    fd.append('otherIncomeClubRows', JSON.stringify(
      otherIncomeRows.filter((row) => row.checked).map((row) => ({
        id: row.id,
        identityId: row.identityId,
        randomId: row.randomId,
        vendorId: row.vendorId,
        amount: row.amount,
        checked: true,
      })),
    ));

    attachFiles.forEach((file) => {
      fd.append('attach_file', file);
    });

    return fd;
  };

  const validateClient = async (status) => {
    const missing = [
      [form.shipOwner, 'Invoicing Company'],
      [form.invType, 'Invoice Type'],
      [form.invoiceNo, 'Invoice Number'],
      [form.invoiceDate, 'Invoice Date'],
      [form.exchangeRate, 'Exchange Rate'],
      [form.exchangeCurrency, 'Exchange Currency'],
      [form.paymentTerms, 'Payment Terms'],
      ...(sec.holdPayable ? [[form.paymentStatus, 'Invoice Hold / Payable']] : []),
      ...(sec.hireDetails ? [
        [form.atten, 'Attn'],
        [form.exchangeDate, 'Exchange Date'],
        [form.nob, 'Banking Details'],
      ] : []),
    ].find(([value]) => !String(value || '').trim());

    if (missing) {
      await alert({
        title: 'Missing Information',
        message: `Please fill ${missing[1]}.`,
        confirmLabel: 'OK',
      });
      return false;
    }

    if (sec.adjustments) {
      const filled = (row) => String(row.description || '').trim() || String(row.amount || '').trim()
        || row.costType || row.fixtureNo;
      const bad = [...addAdjRows, ...lessAdjRows].find((row) => filled(row)
        && !(row.costType && row.fixtureNo && row.vessel && String(row.amount || '').trim()));
      if (bad) {
        await alert({ title: 'Missing Information', message: 'Please select all the fields in Adjustment', confirmLabel: 'OK' });
        return false;
      }
    }
    if (sec.costType) {
      const bad = [...addRows, ...subRows].find((row) => (String(row.description || '').trim()
        || String(row.amount || '').trim()) && !row.costType);
      if (bad) {
        await alert({ title: 'Missing Information', message: 'Please Select Cost Type', confirmLabel: 'OK' });
        return false;
      }
    }

    if (Number(status) === 1 && !(form.selApprovers || []).length) {
      await alert({
        title: 'Missing Information',
        message: 'Please select Level 1 Approvers first.',
        confirmLabel: 'OK',
      });
      return false;
    }
    return true;
  };

  const handleSubmit = async (status) => {
    const ok = await validateClient(status);
    if (!ok) return;

    if (Number(status) !== 0) {
      const confirmed = await confirm({
        title: 'Confirmation',
        message: 'Are you sure you want to Submit?',
        confirmLabel: 'OK',
        cancelLabel: 'Cancel',
      });
      if (!confirmed) return;
    }

    setSaving(true);
    setError('');
    try {
      await cfg.save(buildFormData(status));
      notifyRecentWorkUpdated();
      await alert({
        title: 'Saved',
        message: Number(status) === 0
          ? 'Invoice saved as draft.'
          : 'Invoice submitted successfully.',
        confirmLabel: 'OK',
      });
      setReloadToken((token) => token + 1);
    } catch (err) {
      setError(err.message || 'Failed to save invoice.');
    } finally {
      setSaving(false);
    }
  };

  const handlePaymentSubmit = async (payload) => {
    await cfg.pay(paymentInvoice.invoiceId, payload);
    setPaymentInvoice(null);
    await alert({
      title: 'Saved',
      message: 'Payment recorded successfully.',
      confirmLabel: 'OK',
    });
    setReloadToken((token) => token + 1);
  };

  const handleInvoiceAction = async (action, invoice) => {
    try {
      if (action === 'pdf') {
        await cfg.pdf(invoice.invoiceId);
        return;
      }
      if (action === 'payment') {
        setPaymentInvoice(invoice);
        return;
      }

      const messages = {
        cancel: 'Are you sure you want to cancel this invoice?',
        reopen: 'Are you sure you want to reopen this invoice?',
        delete: 'Are you sure you want to delete this invoice permanently?',
      };
      const confirmed = await confirm({
        title: 'Confirmation',
        message: messages[action] || 'Are you sure?',
        confirmLabel: 'OK',
        cancelLabel: 'Cancel',
      });
      if (!confirmed) return;

      setSaving(true);
      if (action === 'cancel') await cfg.cancel(invoice.invoiceId);
      if (action === 'reopen') await cfg.reopen(invoice.invoiceId);
      if (action === 'delete') await cfg.remove(invoice.invoiceId);
      await alert({
        title: 'Done',
        message: 'Action completed successfully.',
        confirmLabel: 'OK',
      });
      setReloadToken((token) => token + 1);
    } catch (err) {
      setError(err.message || 'Action failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleGeneratePdf = async () => {
    if (!invoiceId) return;
    try {
      await cfg.pdf(invoiceId);
    } catch (err) {
      setError(err.message || 'Failed to generate PDF.');
    }
  };

  const taxEnabled = String(form.taxApplicable) === '1';
  const gstMode = String(form.gstVat) === '1';
  const status = invoiceStatus;
  const hasDraft = status != null && !Number.isNaN(status);
  const editableByCreator = !hasDraft || status === 0 || status === 2;

  const showCreatorActions = editableByCreator;
  const showApprover1Actions = auth.approver1 && hasDraft && (status === 1 || status === 4);
  const showApprover2Actions = auth.approver2 && hasDraft && status === 3;

  const approveStatusApp1 = auth.hasApp2 ? 3 : 5;
  const reviewStatusApp2 = auth.hasApp1 ? 4 : 2;

  const existingInvoices = context?.existingInvoices || [];
  const pageTitle = cfg.pageTitle(context, urlContext);
  const amountLabel = context?.amountTitle || amountTitle || 'Amount';
  const currencyLabel = context?.currency || form.exchangeCurrency || 'USD';
  const netLabel = sec.hireDetails ? 'Final Amount (USD) to invoice' : 'Amount Payable';

  // TC Other Invoice has its own screen (Spot finance-page layout); data and saving stay here.
  if (profile === 'tc') {
    const actions = [
      ...(showCreatorActions ? [
        { label: 'Save', variant: 'primary', onClick: () => handleSubmit(0) },
        { label: 'Send for Approval', variant: 'accent', onClick: () => handleSubmit(auth.sendForApprovalStatus) },
      ] : []),
      ...(showApprover1Actions ? [
        { label: 'Send for Review', variant: 'primary', onClick: () => handleSubmit(2) },
        { label: 'Submit & Approve', variant: 'accent', onClick: () => handleSubmit(approveStatusApp1) },
      ] : []),
      ...(showApprover2Actions ? [
        { label: 'Send for Review', variant: 'primary', onClick: () => handleSubmit(reviewStatusApp2) },
        { label: 'Submit & Approve', variant: 'accent', onClick: () => handleSubmit(5) },
      ] : []),
    ];
    const lineSection = (tag, title, rows, setRows, factory, adjustment = false) => ({
      tag,
      title,
      rows,
      adjustment,
      onAdd: () => addLine(rows, setRows, factory),
      onRemove: (lineId) => removeLine(rows, setRows, lineId, factory),
      onUpdate: (lineId, patch) => updateLine(rows, setRows, lineId, patch),
    });
    return (
      <OpsTcOtherInvoiceView
        vm={{
          context,
          form,
          loading,
          saving,
          error,
          loadFailed: !loading && !context && !error,
          backHref,
          invoiceId,
          pageTitle,
          hasDraft,
          status,
          updateField,
          updateGst,
          sgstCgstLocked,
          igstLocked,
          taxEnabled,
          gstMode,
          totals,
          netLabel,
          amountLabel,
          currencyLabel,
          ownerOptions,
          invTypeOptions,
          currencyOptions,
          bankingOptions: bankingOptions.map((option) => (option.value === '' ? { ...option, label: 'Select' } : option)),
          bankingDetail,
          costOptions,
          fixtureOptions,
          vesselOptionsFor: (row) => fixtureVesselOptions(row, fixtureOptions, vesselOptions),
          attachFiles,
          setAttachFiles,
          existingUpload,
          existingUploadName,
          lines: [
            lineSection('add', 'Add Adjustment', addAdjRows, setAddAdjRows, EMPTY_ADJ, true),
            lineSection('add', 'Other Add', addRows, setAddRows, EMPTY_LINE),
            lineSection('less', 'Less Adjustment', lessAdjRows, setLessAdjRows, EMPTY_ADJ, true),
            lineSection('less', 'Other Less', subRows, setSubRows, EMPTY_LINE),
          ],
          existingInvoices,
          actions,
          onInvoiceAction: handleInvoiceAction,
          onGeneratePdf: handleGeneratePdf,
          paymentModal: paymentInvoice ? (
            <PaymentModal
              key={paymentInvoice.invoiceId}
              invoice={paymentInvoice}
              onClose={() => setPaymentInvoice(null)}
              onSubmit={handlePaymentSubmit}
              receipt
            />
          ) : null,
        }}
      />
    );
  }

  return (
    <div className={`zafira-page ${styles.page}`}>
      {(loading || saving) ? (
        <LoadingOverlay show label={saving ? 'Saving invoice…' : 'Loading invoice…'} />
      ) : null}

      <div className={styles.toolbar}>
        <Button variant="outline" label="Back" href={backHref} disabled={saving} />
        {invoiceId ? (
          <Button
            variant="outline"
            label="Generate PDF"
            onClick={handleGeneratePdf}
            disabled={loading || saving}
          />
        ) : null}
        {showCreatorActions ? (
          <>
            <Button
              variant="primary"
              label="Save"
              onClick={() => handleSubmit(0)}
              disabled={loading || saving || !context}
            />
            <Button
              variant="accent"
              label="Send for Approval"
              onClick={() => handleSubmit(auth.sendForApprovalStatus)}
              disabled={loading || saving || !context}
            />
          </>
        ) : null}
        {showApprover1Actions ? (
          <>
            <Button
              variant="primary"
              label="Send for Review"
              onClick={() => handleSubmit(2)}
              disabled={loading || saving || !context}
            />
            <Button
              variant="accent"
              label="Submit & Approve"
              onClick={() => handleSubmit(approveStatusApp1)}
              disabled={loading || saving || !context}
            />
          </>
        ) : null}
        {showApprover2Actions ? (
          <>
            <Button
              variant="primary"
              label="Send for Review"
              onClick={() => handleSubmit(reviewStatusApp2)}
              disabled={loading || saving || !context}
            />
            <Button
              variant="accent"
              label="Submit & Approve"
              onClick={() => handleSubmit(5)}
              disabled={loading || saving || !context}
            />
          </>
        ) : null}
      </div>

      <h2 className={styles.title}>
        {pageTitle}
        {hasDraft ? ` (Status ${status})` : ''}
      </h2>
      {sec.hireDetails && context ? (
        <p className={styles.muted}>
          <Link to={appPath(`/internal-user/vc/ops-tc/cost-sheet?comid=${encodeURIComponent(context.comId)}`)}>
            {context.tcNo || '—'}
          </Link>
          {' · '}{context.vesselName || '—'}{' · '}{context.vendorName || '—'}
        </p>
      ) : null}

      {error ? <div className={styles.error}>{error}</div> : null}

      {!loading && context ? (
        <>
          <div className={styles.infoGrid}>
            <div className={styles.panel}>
              <p className={styles.panelLabel}>Invoicing Company</p>
              <FormSelect
                id="shipOwner"
                label="Owner"
                required
                value={form.shipOwner}
                options={ownerOptions}
                onChange={(value) => updateField('shipOwner', value)}
              />
            </div>
            <div className={styles.panel}>
              <p className={styles.panelLabel}>To</p>
              <p className={styles.metaLine}><strong>{context.vendorName || '—'}</strong></p>
              {sec.hireDetails
                ? (context.vendorAddressLines || []).map((line) => (
                  <p key={line} className={styles.metaLine}>{line}</p>
                ))
                : <p className={styles.metaLine}>{context.vendorAddress || '—'}</p>}
            </div>
            {sec.freightDetails ? (
              <div className={styles.panel}>
                <p className={styles.panelLabel}>Freight Details</p>
                <p className={styles.metaLine}>Fixture Ref.: {context.voyageNo || '—'}</p>
                <p className={styles.metaLine}>Vessel: {context.vesselName || '—'}</p>
                <p className={styles.metaLine}>CP Date: {context.cpDate || '—'}</p>
                <p className={styles.metaLine}>Port of Loading: {context.loadPorts || '—'}</p>
                <p className={styles.metaLine}>Port of Discharging: {context.dischargePorts || '—'}</p>
              </div>
            ) : null}
            {sec.hireDetails ? (
              <div className={styles.panel}>
                <p className={styles.panelLabel}>Hire Details</p>
                <p className={styles.metaLine}>TC NO :- {context.tcNo || '—'}</p>
                <p className={styles.metaLine}>Vessel :- {context.vesselName || '—'}</p>
                <p className={styles.metaLine}>CP Date :- {context.cpDate || '—'}</p>
                <p className={styles.metaLine}>DEL :- {context.delivery || '—'}</p>
                <p className={styles.metaLine}>RE DEL :- {context.redelivery || '—'}</p>
              </div>
            ) : null}
          </div>

          <div className={styles.formGrid}>
            {sec.vendorManual ? (
              <div className={styles.span2}>
                <Field id="manualVendorName" label="Vendor (Manual)">
                  <textarea
                    id="manualVendorName"
                    className={styles.textarea}
                    value={form.manualVendorName || ''}
                    onChange={(event) => updateField('manualVendorName', event.target.value)}
                  />
                </Field>
              </div>
            ) : null}

            <FormSelect
              id="invType"
              label="Invoice Type"
              required
              value={form.invType}
              options={invTypeOptions}
              onChange={(value) => updateField('invType', value)}
            />
            <Field id="atten" label={sec.hireDetails ? 'Attn *' : 'Attn'}>
              <input
                id="atten"
                className={styles.input}
                value={form.atten || ''}
                onChange={(event) => updateField('atten', event.target.value)}
              />
            </Field>
            <Field id="invoiceNo" label="Invoice Number *">
              <input
                id="invoiceNo"
                className={styles.input}
                value={form.invoiceNo || ''}
                onChange={(event) => updateField('invoiceNo', event.target.value)}
              />
            </Field>
            <Field id="invoiceDate" label="Invoice Date *">
              <DmyDateInput
                id="invoiceDate"
                value={form.invoiceDate || ''}
                onChange={(value) => updateField('invoiceDate', value)}
              />
            </Field>
            <Field id="dueDate" label="Due Date">
              <DmyDateInput
                id="dueDate"
                value={form.dueDate || ''}
                onChange={(value) => updateField('dueDate', value)}
              />
            </Field>
            <Field id="exchangeRate" label="Exchange Rate *">
              <input
                id="exchangeRate"
                className={styles.input}
                value={form.exchangeRate || ''}
                onChange={(event) => updateField('exchangeRate', event.target.value)}
              />
            </Field>
            <Field id="exchangeDate" label={sec.hireDetails ? 'Exchange Date *' : 'Exchange Date'}>
              <DmyDateInput
                id="exchangeDate"
                value={form.exchangeDate || ''}
                onChange={(value) => updateField('exchangeDate', value)}
              />
            </Field>
            {sec.hireDetails ? (
              <>
                <Field id="delDate" label="Delivery Date">
                  <input id="delDate" className={styles.input} readOnly value={context.delDate || ''} />
                </Field>
                <Field id="reDelDate" label="Re Delivery Date">
                  <input id="reDelDate" className={styles.input} readOnly value={context.reDelDate || ''} />
                </Field>
              </>
            ) : null}
            <FormSelect
              id="exchangeCurrency"
              label="Exchange To Currency"
              required
              value={form.exchangeCurrency}
              options={currencyOptions}
              onChange={(value) => updateField('exchangeCurrency', value)}
            />
            <Field id="paymentTerms" label="Payment Terms *">
              <input
                id="paymentTerms"
                className={styles.input}
                value={form.paymentTerms || ''}
                onChange={(event) => updateField('paymentTerms', event.target.value)}
              />
            </Field>

            <div className={styles.span2}>
              <FormSelect
                id="nob"
                label="Banking Details"
                value={form.nob}
                options={bankingOptions}
                onChange={(value) => updateField('nob', value)}
              />
              <BankingPanel
                detail={bankingDetail}
                cBankCheck={cBankCheck}
                onCBankCheckChange={setCBankCheck}
                legacyCorrespondent={Boolean(cfg.legacyCorrespondent)}
              />
            </div>

            <div className={styles.span2}>
              <Field id="attach_file" label="Documents">
                <input
                  id="attach_file"
                  type="file"
                  multiple
                  onChange={(event) => setAttachFiles(Array.from(event.target.files || []))}
                />
                {attachFiles.length ? (
                  <p className={styles.muted}>{attachFiles.length} file(s) selected</p>
                ) : null}
                {existingUploadName || existingUpload ? (
                  <p className={styles.muted}>
                    Existing: {existingUploadName || existingUpload}
                  </p>
                ) : null}
              </Field>
            </div>

            <div className={styles.span4}>
              <Field id="remarks" label="Description">
                <textarea
                  id="remarks"
                  className={styles.textarea}
                  value={form.remarks || ''}
                  onChange={(event) => updateField('remarks', event.target.value)}
                />
              </Field>
            </div>

            <div className={styles.span2}>
              <Field id="grossAmt" label={`${amountLabel} (${currencyLabel})`}>
                <input
                  id="grossAmt"
                  className={styles.input}
                  readOnly
                  value={form.grossAmt || ''}
                />
              </Field>
            </div>
          </div>

          {sec.clubs ? (
            <>
              <ChecklistSection
                title="Club Demurrage / Dispatch"
                rows={demRows}
                onToggle={toggleChecklist(setDemRows)}
              />

              <ChecklistSection
                title="Club Other Income"
                rows={otherIncomeRows}
                onToggle={toggleChecklist(setOtherIncomeRows)}
              />
            </>
          ) : null}

          {sec.adjustments ? (
            <AdjSection
              title="Add Adjustment"
              rows={addAdjRows}
              costOptions={costOptions}
              fixtureOptions={fixtureOptions}
              vesselOptions={vesselOptions}
              onAdd={() => addLine(addAdjRows, setAddAdjRows, EMPTY_ADJ)}
              onRemove={(lineId) => removeLine(addAdjRows, setAddAdjRows, lineId, EMPTY_ADJ)}
              onUpdate={(lineId, patch) => updateLine(addAdjRows, setAddAdjRows, lineId, patch)}
            />
          ) : null}

          <LineSection
            title="Other Add"
            rows={addRows}
            costOptions={sec.costType ? costOptions : null}
            onAdd={() => addLine(addRows, setAddRows)}
            onRemove={(lineId) => removeLine(addRows, setAddRows, lineId)}
            onUpdate={(lineId, patch) => updateLine(addRows, setAddRows, lineId, patch)}
          />

          {sec.adjustments ? (
            <AdjSection
              title="Less Adjustment"
              rows={lessAdjRows}
              costOptions={costOptions}
              fixtureOptions={fixtureOptions}
              vesselOptions={vesselOptions}
              onAdd={() => addLine(lessAdjRows, setLessAdjRows, EMPTY_ADJ)}
              onRemove={(lineId) => removeLine(lessAdjRows, setLessAdjRows, lineId, EMPTY_ADJ)}
              onUpdate={(lineId, patch) => updateLine(lessAdjRows, setLessAdjRows, lineId, patch)}
            />
          ) : null}

          <LineSection
            title="Other Less"
            rows={subRows}
            costOptions={sec.costType ? costOptions : null}
            onAdd={() => addLine(subRows, setSubRows)}
            onRemove={(lineId) => removeLine(subRows, setSubRows, lineId)}
            onUpdate={(lineId, patch) => updateLine(subRows, setSubRows, lineId, patch)}
          />

          <div className={styles.section}>
            <h3 className={styles.sectionTitle}>Tax / GST / VAT</h3>
            <div className={styles.sectionBody}>
              <div className={styles.radioRow}>
                <span>GST/VAT Applicable</span>
                <label>
                  <input
                    type="radio"
                    name="taxApplicable"
                    checked={String(form.taxApplicable) === '1'}
                    onChange={() => updateField('taxApplicable', '1')}
                  />
                  Yes
                </label>
                <label>
                  <input
                    type="radio"
                    name="taxApplicable"
                    checked={String(form.taxApplicable) === '2'}
                    onChange={() => updateField('taxApplicable', '2')}
                  />
                  No
                </label>
              </div>

              {taxEnabled ? (
                <>
                  <div className={styles.radioRow}>
                    <span>Type</span>
                    <label>
                      <input
                        type="radio"
                        name="gstVat"
                        checked={gstMode}
                        onChange={() => updateField('gstVat', '1')}
                      />
                      GST
                    </label>
                    <label>
                      <input
                        type="radio"
                        name="gstVat"
                        checked={!gstMode}
                        onChange={() => updateField('gstVat', '2')}
                      />
                      VAT
                    </label>
                  </div>

                  {gstMode ? (
                    <div className={styles.taxGrid}>
                      <Field id="sgstPercent" label="SGST %">
                        <input
                          id="sgstPercent"
                          className={`${styles.input} ${sgstCgstLocked ? styles.gstLocked : ''}`}
                          value={form.sgstPercent || ''}
                          readOnly={sgstCgstLocked}
                          onChange={(event) => updateGst('sgstPercent', event.target.value)}
                        />
                      </Field>
                      <Field id="sgstAmount" label="SGST Amt">
                        <input className={styles.input} readOnly value={totals.sgstAmount.toFixed(2)} />
                      </Field>
                      <Field id="cgstPercent" label="CGST %">
                        <input
                          id="cgstPercent"
                          className={`${styles.input} ${sgstCgstLocked ? styles.gstLocked : ''}`}
                          value={form.cgstPercent || ''}
                          readOnly={sgstCgstLocked}
                          onChange={(event) => updateGst('cgstPercent', event.target.value)}
                        />
                      </Field>
                      <Field id="cgstAmount" label="CGST Amt">
                        <input className={styles.input} readOnly value={totals.cgstAmount.toFixed(2)} />
                      </Field>
                      <Field id="igstPercent" label="IGST %">
                        <input
                          id="igstPercent"
                          className={`${styles.input} ${igstLocked ? styles.gstLocked : ''}`}
                          value={form.igstPercent || ''}
                          readOnly={igstLocked}
                          onChange={(event) => updateGst('igstPercent', event.target.value)}
                        />
                      </Field>
                      <Field id="igstAmount" label="IGST Amt">
                        <input className={styles.input} readOnly value={totals.igstAmount.toFixed(2)} />
                      </Field>
                    </div>
                  ) : (
                    <div className={styles.taxGrid}>
                      <Field id="vatPercent" label="VAT %">
                        <input
                          id="vatPercent"
                          className={styles.input}
                          value={form.vatPercent || ''}
                          onChange={(event) => updateField('vatPercent', event.target.value)}
                        />
                      </Field>
                      <Field id="vatAmount" label="VAT Amt">
                        <input className={styles.input} readOnly value={totals.vatAmount.toFixed(2)} />
                      </Field>
                    </div>
                  )}
                </>
              ) : null}

              <div className={styles.totals}>
                <div>{netLabel}</div>
                <input className={styles.input} readOnly value={totals.netPayable.toFixed(2)} />
                <div>Amount Payable (After Tax)</div>
                <input className={styles.input} readOnly value={totals.netPayableTax.toFixed(2)} />
                {cfg.showExchanged !== false && parseAmount(form.exchangeRate) > 0 ? (
                  <>
                    <div>Exchanged Amount</div>
                    <input className={styles.input} readOnly value={totals.exchanged.toFixed(2)} />
                  </>
                ) : null}
              </div>
            </div>
          </div>

          <div className={styles.section}>
            <h3 className={styles.sectionTitle}>Invoice</h3>
            <div className={styles.sectionBody}>
              {sec.holdPayable ? (
                <div className={styles.paymentStatus}>
                  <label>
                    <input
                      type="radio"
                      name="payment_status"
                      checked={form.paymentStatus === 'payment_hold'}
                      onChange={() => updateField('paymentStatus', 'payment_hold')}
                    />
                    Invoice Hold
                  </label>
                  <label>
                    <input
                      type="radio"
                      name="payment_status"
                      checked={form.paymentStatus === 'payment_payable'}
                      onChange={() => updateField('paymentStatus', 'payment_payable')}
                    />
                    Invoice Payable
                  </label>
                </div>
              ) : null}

              <div className={styles.approverRow}>
                <div>Level 1 Approver</div>
                <CountryMultiSelect
                  options={context.approvers || []}
                  value={form.selApprovers || []}
                  onChange={(value) => updateField('selApprovers', value)}
                  placeholder="Choose Approver..."
                  searchPlaceholder="Search approver…"
                />
              </div>
            </div>
          </div>

          {existingInvoices.length ? (
            <div className={styles.section}>
              <h3 className={styles.sectionTitle}>Existing Invoices</h3>
              <div className={styles.sectionBody}>
                <div className={styles.tableWrap}>
                  {sec.hireDetails ? (
                  <table className={styles.existingTable}>
                    <thead>
                      <tr>
                        <th>TC No.</th>
                        <th>Invoice Type</th>
                        <th>Vessel</th>
                        <th>Invoice Desc</th>
                        <th>Invoice No.</th>
                        <th>Vendor</th>
                        <th>Amount</th>
                        <th>PDF</th>
                        <th>Cancel</th>
                        <th>Payment Received</th>
                      </tr>
                    </thead>
                    <tbody>
                      {existingInvoices.map((row) => (
                        <tr key={row.invoiceId}>
                          <td>{row.voyageNo || '—'}</td>
                          <td>{row.invoiceType || '—'}</td>
                          <td>{row.vesselName || '—'}</td>
                          <td>{row.shortDesc || '—'}</td>
                          <td>{row.invoiceNo || '—'}</td>
                          <td>{row.chartererName || '—'}</td>
                          <td>{money2(row.amount).toFixed(2)}</td>
                          <td>
                            <Button size="sm" variant="outline" label="Generate PDF" onClick={() => handleInvoiceAction('pdf', row)} />
                          </td>
                          <td>
                            {row.canCancel ? (
                              <Button size="sm" variant="danger" label="Cancel" onClick={() => handleInvoiceAction('cancel', row)} />
                            ) : (row.status === 8 ? <span className={styles.error}>Cancelled</span> : null)}
                          </td>
                          <td>
                            {row.canReceivePayment ? (
                              <Button size="sm" variant="primary" label="Payment Received" onClick={() => handleInvoiceAction('payment', row)} />
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  ) : (
                  <table className={styles.existingTable}>
                    <thead>
                      <tr>
                        <th>Fixture No.</th>
                        <th>Vessel</th>
                        <th>Invoice Type</th>
                        <th>Invoice No</th>
                        <th>Charterer</th>
                        <th>Amount</th>
                        <th>Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {existingInvoices.map((row) => (
                        <tr key={row.invoiceId}>
                          <td>{row.voyageNo || '—'}</td>
                          <td>{row.vesselName || '—'}</td>
                          <td>{row.invoiceType || '—'}</td>
                          <td>{row.invoiceNo || '—'}</td>
                          <td>{row.chartererName || '—'}</td>
                          <td>{row.amount != null ? money2(row.amount).toFixed(2) : '—'}</td>
                          <td>{row.status === 8 ? 'Cancelled' : (row.status ?? '—')}</td>
                          <td>
                            <div className={styles.actionBtns}>
                              {row.canPdf !== false ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  label="PDF"
                                  onClick={() => handleInvoiceAction('pdf', row)}
                                />
                              ) : null}
                              {row.canReceivePayment ? (
                                <Button
                                  size="sm"
                                  variant="primary"
                                  label="Payment"
                                  onClick={() => handleInvoiceAction('payment', row)}
                                />
                              ) : null}
                              {row.canCancel ? (
                                <Button
                                  size="sm"
                                  variant="danger"
                                  label="Cancel"
                                  onClick={() => handleInvoiceAction('cancel', row)}
                                />
                              ) : null}
                              {row.canReopen ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  label="Open"
                                  onClick={() => handleInvoiceAction('reopen', row)}
                                />
                              ) : null}
                              {row.canDelete ? (
                                <Button
                                  size="sm"
                                  variant="danger"
                                  label="Delete"
                                  onClick={() => handleInvoiceAction('delete', row)}
                                />
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  )}
                </div>
              </div>
            </div>
          ) : null}
        </>
      ) : null}

      {!loading && !context && !error ? (
        <div className={styles.error}>
          Unable to load invoice context.{' '}
          <Link to={backHref}>Back to Payment Grid</Link>
        </div>
      ) : null}

      {paymentInvoice ? (
        <PaymentModal
          key={paymentInvoice.invoiceId}
          invoice={paymentInvoice}
          onClose={() => setPaymentInvoice(null)}
          onSubmit={handlePaymentSubmit}
          receipt={sec.hireDetails}
        />
      ) : null}
    </div>
  );
}
