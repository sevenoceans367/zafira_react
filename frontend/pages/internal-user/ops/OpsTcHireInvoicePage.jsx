import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, DmyDateInput, LoadingOverlay, useAlert, useConfirm } from '@bainbridge/shared-ui';
import { appPath } from '@bainbridge/shared-routing';
import {
  calcTcHireInvoice,
  cancelTcHireInvoice,
  deleteTcHireInvoice,
  downloadTcHireInvoicePdf,
  fetchTcHireInvoiceForm,
  receiveTcHireInvoicePayment,
  reopenTcHireInvoice,
  saveTcHireInvoice,
} from '../../../services/tcHireInvoice.js';
import OpsVcBackHeaderActions from './OpsVcBackHeaderActions.jsx';
import VoyageOpsHeading from './VoyageOpsHeading.jsx';
import styles from './OpsTcHireInvoicePage.module.css';

const SOC = { label: 'SOC', href: appPath('/internal-user/vc') };
const TC_OPS = { label: 'TC Ops', href: appPath('/internal-user/vc/ops-tc/in-ops-glance') };
const BREADCRUMBS = [SOC, TC_OPS, { label: 'Contract Finance' }];

const fmt = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? '' : Number(v).toFixed(2));
const num = (v) => { const n = Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
const today = () => {
  const d = new Date();
  return `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
};
const line = () => ({ orcId: '', description: '', amount: '' });
const adj = () => ({ orcId: '', fixtureNo: '', vessel: '', description: '', amount: '' });
const bunker = () => ({ bunkerId: '', qty: '', price: '' });
const offRow = (rate) => ({
  reason: '', offFrom: '', offTo: '', percent: '100', days: '', rate: String(rate ?? ''), bunkers: [bunker()],
});


function Input({ value, onChange, disabled, readOnly, className = '', ...rest }) {
  return (
    <input
      className={`${styles.input} ${readOnly ? styles.ro : ''} ${className}`}
      value={value ?? ''}
      disabled={disabled}
      readOnly={readOnly}
      onChange={onChange ? (e) => onChange(e.target.value) : undefined}
      {...rest}
    />
  );
}

function Sel({ value, onChange, options, disabled, placeholder = '---Select from list---' }) {
  return (
    <select className={styles.select} value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      <option value="">{placeholder}</option>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}

function FieldBox({ label, children, wide }) {
  return (
    <label className={`${styles.field} ${wide ? styles.wide : ''}`}>
      <span>{label}</span>
      {children}
    </label>
  );
}

function PaymentModal({ invoice, onClose, onSaved }) {
  const alert = useAlert();
  const fail = useCallback((message) => alert({ title: "Error", message, confirmLabel: "OK" }), [alert]);
  const [rows, setRows] = useState(() => (invoice.receipts.length
    ? invoice.receipts.map((r) => ({ ...r, amount: String(r.amount) }))
    : [{ date: '', remarks: '', amount: String(invoice.amount) }]));
  const [remarks, setRemarks] = useState(invoice.pRemarks || '');
  const [existing, setExisting] = useState(invoice.attachments || []);
  const [files, setFiles] = useState([]);
  const [saving, setSaving] = useState(false);
  const total = rows.reduce((s, r) => s + num(r.amount), 0);
  const set = (i, patch) => setRows((prev) => prev.map((r, n) => (n === i ? { ...r, ...patch } : r)));
  const submit = async (e) => {
    e.preventDefault();
    if (!rows.some((r) => r.date && r.amount !== '')) { fail('Enter at least one payment date and amount.'); return; }
    setSaving(true);
    try {
      await receiveTcHireInvoicePayment(invoice.invoiceId, { remarks, rows, existing, files });
      onSaved();
    } catch (err) { fail(err.message); } finally { setSaving(false); }
  };
  return (
    <div className={styles.modalBack}>
      <form className={styles.modal} onSubmit={submit}>
        <h3 className={styles.cardTitle}>{invoice.paymentLabel} - {invoice.invoiceNo}</h3>
        <FieldBox label="Invoice Amount"><Input value={fmt(invoice.amount)} readOnly /></FieldBox>
        <FieldBox label="Main Remarks"><Input value={remarks} onChange={setRemarks} /></FieldBox>
        <table className={styles.table}>
          <thead><tr><th>#</th><th>Payment Date</th><th>Payment Remarks</th><th>Payment Received</th><th /></tr></thead>
          <tbody>
            {rows.map((r, i) => (
              // eslint-disable-next-line react/no-array-index-key
              <tr key={i}>
                <td>{i + 1}</td>
                <td><DmyDateInput value={r.date} onChange={(v) => set(i, { date: v })} /></td>
                <td><Input value={r.remarks} onChange={(v) => set(i, { remarks: v })} /></td>
                <td><Input value={r.amount} onChange={(v) => set(i, { amount: v })} /></td>
                <td>{rows.length > 1 ? <button type="button" className={styles.x} onClick={() => setRows(rows.filter((_, n) => n !== i))}>x</button> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div><button type="button" className={styles.btn} onClick={() => setRows([...rows, { date: '', remarks: '', amount: '' }])}>Add</button></div>
        <FieldBox label="Total Payment Received"><Input value={fmt(total)} readOnly /></FieldBox>
        <div className={styles.links}>
          {existing.map((f) => (
            <span key={f.file}>
              <a href={`/attachment/${f.file}`} target="_blank" rel="noreferrer">{f.name}</a>
              <button type="button" className={styles.x} onClick={() => setExisting(existing.filter((x) => x.file !== f.file))}>x</button>
            </span>
          ))}
        </div>
        <FieldBox label="Attachments"><input type="file" multiple onChange={(e) => setFiles([...e.target.files])} /></FieldBox>
        <div className={styles.actions}>
          <Button type="button" variant="outline" label="Cancel" onClick={onClose} />
          <Button type="submit" variant="primary" label={saving ? 'Saving…' : 'Submit'} disabled={saving} />
        </div>
      </form>
    </div>
  );
}

export default function OpsTcHireInvoicePage() {
  const [params] = useSearchParams();
  const comId = params.get('comid') || params.get('comId') || '';
  const page = params.get('page') || '1';
  const randomId = params.get('randomid') || '';
  const invoiceParam = params.get('invoiceid') || '';
  const alert = useAlert();
  const fail = useCallback((message) => alert({ title: "Error", message, confirmLabel: "OK" }), [alert]);
  const confirm = useConfirm();

  const [ctx, setCtx] = useState(null);
  const [m, setM] = useState(null);
  const [totals, setTotals] = useState(null);
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [payFor, setPayFor] = useState(null);
  const [flash, setFlash] = useState('');

  const apply = useCallback((data) => {
    setCtx(data);
    const base = data.view || data.current;
    const model = { ...base };
    if (!data.view && !data.hasDraft) model.invoiceDate = today();
    if (!model.offhireRows?.length) model.offhireRows = [offRow(data.estDailyHire)];
    model.offhireRows = model.offhireRows.map((r) => ({ ...r, bunkers: r.bunkers?.length ? r.bunkers : [bunker()] }));
    ['addRows', 'subRows'].forEach((k) => { if (!model[k]?.length) model[k] = [line()]; });
    ['adjAddRows', 'adjSubRows'].forEach((k) => { if (!model[k]?.length) model[k] = [adj()]; });
    if (!model.holdRows?.length) model.holdRows = [{ description: 'ILOHC', amount: '' }];
    ['bunkerDelRows', 'bunkerRedelRows', 'bunkerOverRows'].forEach((k) => { if (!model[k]?.length) model[k] = [bunker()]; });
    setM(model);
    setTotals(data.view ? data.view.totals : data.totals);
    setFiles([]);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      apply(await fetchTcHireInvoiceForm({ comid: comId, randomid: randomId, page, invoiceId: invoiceParam }));
    } catch (err) { fail(err.message); } finally { setLoading(false); }
  }, [apply, comId, randomId, page, invoiceParam, fail]);

  useEffect(() => { load(); }, [load]);

  const readOnlyView = Boolean(ctx?.view);
  const status = ctx?.hasDraft ? ctx.current.status : null;
  const canEdit = !readOnlyView && (ctx?.allowedStatuses?.length > 0) && !(ctx?.accrualLocked && !ctx?.hasDraft);
  const dis = !canEdit || saving;

  // Live calculation (Legacy getFullClaculation), server side.
  const seq = useRef(0);
  useEffect(() => {
    if (!m || !ctx || readOnlyView) return undefined;
    const handle = setTimeout(async () => {
      const mine = ++seq.current;
      try {
        const out = await calcTcHireInvoice({ ...m, comId, randomId: ctx.randomId });
        if (mine === seq.current) setTotals(out);
      } catch { /* keep the previous numbers */ }
    }, 250);
    return () => clearTimeout(handle);
  }, [m, ctx, comId, readOnlyView]);

  const set = (patch) => setM((prev) => ({ ...prev, ...patch }));
  const setRow = (key, i, patch) => setM((prev) => ({ ...prev, [key]: prev[key].map((r, n) => (n === i ? { ...r, ...patch } : r)) }));
  const addRow = (key, make) => setM((prev) => ({ ...prev, [key]: [...prev[key], make()] }));
  const delRow = (key, i, make) => setM((prev) => {
    const rows = prev[key].filter((_, n) => n !== i);
    return { ...prev, [key]: rows.length ? rows : [make()] };
  });

  const costOptions = useMemo(() => (ctx?.costOptions || []).map((o) => ({ value: o.value, label: o.name })), [ctx]);
  const fixtureOptions = useMemo(() => (ctx?.fixtures || []).map((f) => ({ value: f.id, label: f.name })), [ctx]);
  const gradeOptions = useMemo(() => (ctx?.bunkerGrades || []).map((g) => ({ value: g.id, label: g.name })), [ctx]);

  if (!ctx || !m) {
    return (
      <div className={`zafira-page ${styles.page}`}>
        <LoadingOverlay show={loading} label="Loading hire invoice…" />
      </div>
    );
  }

  const t = totals || {};
  const tp = readOnlyView ? null : t.periods || [];
  const backHref = appPath(`/internal-user/vc/ops-tc/payment-grid?comid=${encodeURIComponent(comId)}&page=${encodeURIComponent(page)}`);
  const worksheetHref = appPath(`/internal-user/vc/ops-tc/cost-sheet?comid=${encodeURIComponent(comId)}`);
  const generated = ctx.generatedInvoiceNo;
  const netPayable = num(t.netPayable);
  const negative = netPayable < 0;
  const taxOn = Number(m.tax.applicable) === 1;
  const gst = Number(m.tax.type) !== 2;
  const bankPick = ctx.companyBanks.find((b) => b.id === String(m.bankingId));
  const vendorPick = ctx.vendorBanks.find((b) => b.id === String(m.vendorBank));

  const onType = (v) => {
    const invoiceNo = v === 'PFHS' ? `${ctx.tcNo}PFHS` : (v ? generated : ctx.tcNo);
    set({ invoiceType: v, invoiceNo: m.invoiceId && m.invoiceType === v ? m.invoiceNo : invoiceNo });
  };

  const buttons = (() => {
    const allowed = ctx.allowedStatuses || [];
    if (!allowed.length || readOnlyView) return [];
    const creatorBranch = status == null || status === 0 || status === 2;
    return [
      { status: allowed[0], label: creatorBranch ? 'Submit to edit' : 'Send for Review', variant: 'outline' },
      { status: allowed[1], label: creatorBranch ? 'Send for Approval' : 'Submit & Approve', variant: 'accent' },
    ];
  })();

  const submit = async (nextStatus) => {
    const required = [
      ['shipOwner', 'Invoicing Company'], ['invoiceType', 'Invoice Type'], ['attn', 'Attn'], ['invoiceDate', 'Invoice Date'],
      ['dueDate', 'Due Date'], ['exchangeRate', 'Exchange Rate'], ['exchangeDate', 'Exchange Date'],
      ['exchangeCurrency', 'Exchange To Currency'], ['paymentTerms', 'Payment Terms'],
    ];
    const missing = required.find(([k]) => !String(m[k] ?? '').trim());
    if (missing) { fail(`${missing[1]} is required.`); return; }
    if (!m.hireRows[0]?.to) { fail('Hire To is required.'); return; }
    if (!m.paymentStatus) { fail('Please select Invoice Hold or Invoice Payable.'); return; }
    if (nextStatus === 1 && !m.selApprovers.length) { fail('Please select Level 1 Approvers first.'); return; }
    if (!(await confirm({ title: 'Save', message: 'Are you sure you want to save this data ?' }))) return;
    setSaving(true);
    try {
      const body = { ...m, comId, randomId: ctx.randomId, page, status: nextStatus, existingUpload: m.upload, existingUploadName: m.uploadName };
      ['upload', 'uploadName'].forEach((k) => delete body[k]);
      delete body.stored;
      await saveTcHireInvoice(body, files);
      setFlash(nextStatus >= 5 ? 'Hire Invoice approved.' : 'Hire Invoice added/updated successfully.');
      await load();
    } catch (err) { fail(err.message); } finally { setSaving(false); }
  };

  const act = async (fn, message, ask) => {
    if (ask && !(await confirm({ title: 'Confirm', message: ask }))) return;
    setSaving(true);
    try { await fn(); setFlash(message); await load(); } catch (err) { fail(err.message); } finally { setSaving(false); }
  };

  const removeUpload = (file) => {
    const files1 = m.upload.split(',');
    const names = m.uploadName.split(',');
    const keep = files1.map((f, i) => [f, names[i]]).filter(([f]) => f !== file);
    set({ upload: keep.map((k) => k[0]).join(','), uploadName: keep.map((k) => k[1]).join(',') });
  };
  const uploads = m.upload ? m.upload.split(',').map((f, i) => ({ file: f, name: m.uploadName.split(',')[i] || f })).filter((f) => f.file) : [];

  const otherRows = (key, title, extraNote) => (
    <div className={styles.section}>
      <div className={styles.sectionTitle}>{title}{extraNote}</div>
      {m[key].map((r, i) => (
        // eslint-disable-next-line react/no-array-index-key
        <div key={i} className={`${styles.row} ${styles.rowOther}`}>
          {dis ? <span /> : <button type="button" className={styles.x} onClick={() => delRow(key, i, line)}>x</button>}
          <Sel value={r.orcId} onChange={(v) => setRow(key, i, { orcId: v })} options={costOptions} disabled={dis} />
          <Input value={r.description} onChange={(v) => setRow(key, i, { description: v })} disabled={dis} placeholder="Description..." />
          <Input value={r.amount} onChange={(v) => setRow(key, i, { amount: v })} disabled={dis} placeholder="Amount" className={styles.num} />
        </div>
      ))}
      {!dis ? <button type="button" className={styles.btn} onClick={() => addRow(key, line)}>Add</button> : null}
    </div>
  );

  const adjRows = (key, title) => (
    <div className={styles.section}>
      <div className={styles.sectionTitle}>{title}</div>
      <div className={`${styles.row} ${styles.rowAdj} ${styles.label}`}><span /><span>Cost type</span><span>Fixture no</span><span>Vessel</span><span>Description</span><span>Amount</span></div>
      {m[key].map((r, i) => {
        const vessels = [...new Set(ctx.fixtures.filter((f) => f.id === r.fixtureNo && f.vesselName).map((f) => f.vesselName))];
        return (
          // eslint-disable-next-line react/no-array-index-key
          <div key={i} className={`${styles.row} ${styles.rowAdj}`}>
            {dis ? <span /> : <button type="button" className={styles.x} onClick={() => delRow(key, i, adj)}>x</button>}
            <Sel value={r.orcId} onChange={(v) => setRow(key, i, { orcId: v })} options={costOptions} disabled={dis} />
            <Sel value={r.fixtureNo} onChange={(v) => setRow(key, i, { fixtureNo: v, vessel: '' })} options={fixtureOptions} disabled={dis} />
            <Sel
              value={r.vessel}
              onChange={(v) => setRow(key, i, { vessel: v })}
              options={[...new Set([...vessels, r.vessel].filter(Boolean))].map((v) => ({ value: v, label: v }))}
              disabled={dis}
            />
            <Input value={r.description} onChange={(v) => setRow(key, i, { description: v })} disabled={dis} />
            <Input value={r.amount} onChange={(v) => setRow(key, i, { amount: v })} disabled={dis} className={styles.num} />
          </div>
        );
      })}
      {!dis ? <button type="button" className={styles.btn} onClick={() => addRow(key, adj)}>Add</button> : null}
    </div>
  );

  const bunkerBlock = (key, flagKey, title, totalKey) => (
    <div className={styles.section}>
      <label className={styles.chk}>
        <input type="checkbox" checked={Boolean(m[flagKey])} disabled={dis} onChange={(e) => set({ [flagKey]: e.target.checked })} />
        {title}
      </label>
      {m[flagKey] ? (
        <>
          <div className={`${styles.row} ${styles.rowBunker} ${styles.label}`}><span /><span>Bunker Grade</span><span>Qty(MT)</span><span>Price(USD)</span><span>Amount(USD)</span></div>
          {m[key].map((r, i) => (
            // eslint-disable-next-line react/no-array-index-key
            <div key={i} className={`${styles.row} ${styles.rowBunker}`}>
              {dis || key !== 'bunkerOverRows' ? <span /> : <button type="button" className={styles.x} onClick={() => delRow(key, i, bunker)}>x</button>}
              <Sel value={r.bunkerId} onChange={(v) => setRow(key, i, { bunkerId: v })} options={gradeOptions} disabled={dis} />
              <Input value={r.qty} onChange={(v) => setRow(key, i, { qty: v })} disabled={dis} className={styles.num} />
              <Input value={r.price} onChange={(v) => setRow(key, i, { price: v })} disabled={dis} className={styles.num} />
              <Input value={fmt(readOnlyView ? r.amount : t[totalKey]?.[i]?.amount ?? r.amount)} readOnly className={styles.num} />
            </div>
          ))}
          {key === 'bunkerOverRows' && !dis ? <button type="button" className={styles.btn} onClick={() => addRow(key, bunker)}>Add</button> : null}
        </>
      ) : null}
    </div>
  );

  const rateOptions = (ctx.offhireRateOptions || []).map((r) => ({ value: String(r), label: String(r) }));

  return (
    <div className={`zafira-page ${styles.page}`}>
      <VoyageOpsHeading
        title="Hire Invoice"
        contractType="TC Hire Invoice"
        voyageNo={ctx.tcNo}
        vesselName={[ctx.vesselName, ctx.charterer?.name].filter(Boolean).join(' · ')}
        worksheetHref={worksheetHref}
        breadcrumbs={[...BREADCRUMBS.slice(0, 2), { label: 'Contract Finance', href: backHref }]}
        currentPage="Hire Invoice"
      />
      <OpsVcBackHeaderActions backHref={backHref} disabled={saving} />
      {(loading || saving) ? <LoadingOverlay show label={saving ? 'Saving…' : 'Loading hire invoice…'} /> : null}
      {flash ? <div className={styles.banner}>{flash}</div> : null}
      {readOnlyView ? (
        <div className={styles.banner}>
          Viewing saved invoice {m.invoiceNo} (read only).{' '}
          <Link to={appPath(`/internal-user/vc/ops-tc/hire-invoice?comid=${comId}&page=${page}&randomid=${ctx.randomId}`)} reloadDocument>Back to form</Link>
        </div>
      ) : null}
      {ctx.accrualLocked && !ctx.hasDraft ? <div className={styles.banner}>An approved Accrual invoice exists; the creation form is hidden.</div> : null}
      {ctx.hasDraft ? (
        <div className={styles.label}>
          (LAST UPDATED BY/TIME) {m.lastUpdatedBy}-{m.lastUpdatedAt}{' '}
          <button type="button" className={styles.btn} onClick={() => downloadTcHireInvoicePdf(m.invoiceId).catch((e) => fail(e.message))}>Generate PDF</button>
        </div>
      ) : null}

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>TC HIRE INVOICE CREATION</h2>
        <div className={styles.grid}>
          <FieldBox label="Invoicing Company :">
            <Sel value={m.shipOwner} onChange={(v) => set({ shipOwner: v })} disabled={dis} options={ctx.owners.map((o) => ({ value: o.id, label: o.name }))} />
          </FieldBox>
          <FieldBox label="To :"><div>{ctx.charterer?.address}</div></FieldBox>
          <FieldBox label="Vendor (Manual):">
            <textarea className={styles.textarea} rows={4} value={m.manualVendorName} disabled={dis} onChange={(e) => set({ manualVendorName: e.target.value })} />
          </FieldBox>
          <FieldBox label="Hire Details :">
            <div>TC NO :- {ctx.tcNo}<br />Vessel :- {ctx.vesselName}<br />CP Date :- {ctx.cpDate}<br />DEL :- {ctx.delPort}<br />RE DEL :- {ctx.redelPort}</div>
          </FieldBox>
        </div>
      </section>

      <section className={styles.card}>
        <div className={styles.grid}>
          <FieldBox label="Invoice Type">
            <Sel value={m.invoiceType} onChange={onType} disabled={dis} options={ctx.invoiceTypes.map((o) => ({ value: o.id, label: o.name }))} />
          </FieldBox>
          <FieldBox label="Attn"><Input value={m.attn} onChange={(v) => set({ attn: v })} disabled={dis} /></FieldBox>
          <FieldBox label="Invoice Number"><Input value={m.invoiceNo} readOnly onChange={(v) => set({ invoiceNo: v.replace(/\s/g, '') })} /></FieldBox>
          <FieldBox label="Invoice Date"><DmyDateInput value={m.invoiceDate} onChange={(v) => set({ invoiceDate: v })} disabled={dis} /></FieldBox>
          <FieldBox label="Due Date"><DmyDateInput value={m.dueDate} onChange={(v) => set({ dueDate: v })} disabled={dis} /></FieldBox>
          <FieldBox label="Exchange Rate"><Input value={m.exchangeRate} onChange={(v) => set({ exchangeRate: v })} disabled={dis} /></FieldBox>
          <FieldBox label="Exchange Date"><DmyDateInput value={m.exchangeDate} onChange={(v) => set({ exchangeDate: v })} disabled={dis} /></FieldBox>
          <FieldBox label="Exchange To Currency">
            <Sel value={m.exchangeCurrency} onChange={(v) => set({ exchangeCurrency: v })} disabled={dis} options={ctx.currencies.map((o) => ({ value: o.id, label: o.name }))} />
          </FieldBox>
          <FieldBox label="Delivery Date"><Input value={ctx.deliveryDate} readOnly /></FieldBox>
          <FieldBox label="Re Delivery Date"><Input value={ctx.redeliveryDate} readOnly /></FieldBox>
          <FieldBox label="Payment Terms"><Input value={m.paymentTerms} onChange={(v) => set({ paymentTerms: v })} disabled={dis} /></FieldBox>
          <FieldBox label="Description"><textarea className={styles.textarea} rows={2} value={m.description} disabled={dis} onChange={(e) => set({ description: e.target.value })} /></FieldBox>
          {!negative ? (
            <FieldBox label="Banking Details" wide>
              <Sel value={m.bankingId} onChange={(v) => set({ bankingId: v })} disabled={dis} options={ctx.companyBanks.map((b) => ({ value: b.id, label: b.name }))} />
              {bankPick ? (
                <div className={styles.bank}>
                  <span>Address: {bankPick.address}</span><span>Beneficiary A/C No.: {bankPick.accountNo}</span>
                  <span>Beneficiary Bank: {bankPick.bank}</span><span>Bank Address: {bankPick.bankAddress}</span>
                  <span>Swift: {bankPick.swiftCode}</span><span>IBAN No.: {bankPick.ibanNo}</span><span>FED ABA: {bankPick.fedAba}</span>
                  <span>CORRESPONDENT Bank Name: {bankPick.correspondentBankName}</span><span>Address: {bankPick.correspondentAddress}</span>
                  <span>Account Number: {bankPick.correspondentAccountNo}</span><span>Swift Code: {bankPick.correspondentSwiftCode}</span>
                </div>
              ) : null}
            </FieldBox>
          ) : (
            <FieldBox label="Banking Details (Charterer)" wide>
              <Sel value={m.vendorBank} onChange={(v) => set({ vendorBank: v })} disabled={dis} options={ctx.vendorBanks.map((b) => ({ value: b.id, label: b.name }))} />
              {vendorPick ? (
                <div className={styles.bank}>
                  <span>Address: {vendorPick.address}</span><span>Account No.: {vendorPick.accountNo}</span>
                  <span>Bank: {vendorPick.bank}</span><span>Bank Address: {vendorPick.bankAddress}</span>
                  <span>Swift: {vendorPick.swiftCode}</span><span>IBAN No.: {vendorPick.ibanNo}</span>
                </div>
              ) : null}
            </FieldBox>
          )}
          <FieldBox label="Documents" wide>
            {!dis ? <input type="file" multiple onChange={(e) => setFiles([...e.target.files])} /> : null}
            <div className={styles.links}>
              {uploads.map((f) => (
                <span key={f.file}>
                  <a href={`/attachment/${f.file}`} target="_blank" rel="noreferrer">{f.name}</a>
                  {!dis ? <button type="button" className={styles.x} onClick={() => removeUpload(f.file)}>x</button> : null}
                </span>
              ))}
            </div>
          </FieldBox>
        </div>
      </section>

      <section className={styles.card}>
        <div className={styles.totals}>
          <strong>Total TC Hire({ctx.currency}):</strong><Input value={fmt(ctx.totalTcHire)} readOnly className={styles.num} />
        </div>
        <table className={styles.table}>
          <thead><tr><th>HIRE DAYS</th><th>Hire(USD/Day)</th><th>Hire From</th><th>Hire To</th><th>Hire Day</th><th>Hire(USD)</th></tr></thead>
          <tbody>
            {m.hireRows.map((r, i) => (
              <tr key={r.randomId}>
                <td>{r.totalDays}</td>
                <td>{fmt(r.rate)}</td>
                <td>{r.from}</td>
                <td>
                  <Input value={r.to} onChange={(v) => setRow('hireRows', i, { to: v })} disabled={dis} placeholder="dd-mm-yyyy hh:mm" />
                </td>
                <td>{(readOnlyView ? r.invDays : tp?.[i]?.invDays ?? 0)}</td>
                <td>{fmt(readOnlyView ? r.invHire : tp?.[i]?.invHire ?? 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className={styles.totals}>
          <strong>Total Hire for this Invoice :</strong><Input value={fmt(t.totalHire)} readOnly className={styles.num} />
        </div>

        {adjRows('adjAddRows', 'Add Adjustment')}

        <div className={styles.sectionTitle}>Other Add:</div>
        <div className={styles.grid}>
          <label className={styles.chk}>
            <input type="checkbox" checked={Boolean(m.chkBallastBonus)} disabled={dis} onChange={(e) => set({ chkBallastBonus: e.target.checked })} />
            Ballast Bonus {m.chkBallastBonus ? <Input value={fmt(ctx.ballastBonus)} readOnly /> : null}
          </label>
          <FieldBox label={`CVE(${ctx.currency})`}>
            <Input value={m.cveMonth} onChange={(v) => set({ cveMonth: v })} disabled={dis} />
          </FieldBox>
          <FieldBox label="CVE Amount"><Input value={fmt(t.cveAmount)} readOnly className={styles.num} /></FieldBox>
        </div>
        {otherRows('addRows', 'Others (Add)')}

        {adjRows('adjSubRows', 'Less Adjustment')}

        <div className={styles.sectionTitle}>Other Less:</div>
        <div className={styles.grid}>
          <FieldBox label="Address Commission(%)"><Input value={m.addrCommPer} onChange={(v) => set({ addrCommPer: v })} disabled={dis} /></FieldBox>
          <FieldBox label="Address Commission Amount"><Input value={fmt(t.addrCommAmount)} readOnly className={styles.num} /></FieldBox>
          <FieldBox label="Broker Commission(%)"><Input value={m.broCommPer} onChange={(v) => set({ broCommPer: v })} disabled={dis} /></FieldBox>
          <FieldBox label="Broker Commission Amount"><Input value={fmt(t.broCommAmount)} readOnly className={styles.num} /></FieldBox>
        </div>
        {otherRows('subRows', 'Others (Less)')}

        <div className={styles.section}>
          <label className={styles.chk}>
            <input type="checkbox" checked={Boolean(m.chkOffhire)} disabled={dis} onChange={(e) => set({ chkOffhire: e.target.checked })} />
            Off-hire({ctx.currency})
          </label>
          {m.chkOffhire ? (
            <>
              {m.offhireRows.map((r, i) => {
                const calc = t.offhireRows?.[i];
                return (
                  // eslint-disable-next-line react/no-array-index-key
                  <div key={i} className={styles.card}>
                    <div className={styles.grid}>
                      <FieldBox label="Off Hire Reason"><Input value={r.reason} onChange={(v) => setRow('offhireRows', i, { reason: v })} disabled={dis} /></FieldBox>
                      <FieldBox label="From"><Input value={r.offFrom} onChange={(v) => setRow('offhireRows', i, { offFrom: v })} disabled={dis} placeholder="dd-mm-yyyy HH:MM" /></FieldBox>
                      <FieldBox label="To"><Input value={r.offTo} onChange={(v) => setRow('offhireRows', i, { offTo: v })} disabled={dis} placeholder="dd-mm-yyyy HH:MM" /></FieldBox>
                      <FieldBox label="%"><Input value={r.percent} onChange={(v) => setRow('offhireRows', i, { percent: v })} disabled={dis} /></FieldBox>
                      <FieldBox label="Off Hire Days"><Input value={r.offFrom && r.offTo ? (calc?.days ?? r.days) : r.days} onChange={(v) => setRow('offhireRows', i, { days: v })} disabled={dis || Boolean(r.offFrom && r.offTo)} /></FieldBox>
                      <FieldBox label="Per Day"><Sel value={String(r.rate)} onChange={(v) => setRow('offhireRows', i, { rate: v })} options={rateOptions} disabled={dis} /></FieldBox>
                      <FieldBox label="Amount"><Input value={fmt(readOnlyView ? r.amount : calc?.amount ?? 0)} readOnly className={styles.num} /></FieldBox>
                    </div>
                    <div className={`${styles.row} ${styles.rowBunker} ${styles.label}`}><span /><span>Bunker Grade</span><span>Qty(MT)</span><span>Price(USD)</span><span>Amount(USD)</span></div>
                    {r.bunkers.map((b, j) => (
                      // eslint-disable-next-line react/no-array-index-key
                      <div key={j} className={`${styles.row} ${styles.rowBunker}`}>
                        {dis ? <span /> : <button type="button" className={styles.x} onClick={() => setRow('offhireRows', i, { bunkers: r.bunkers.filter((_, n) => n !== j) })}>x</button>}
                        <Sel value={b.bunkerId} onChange={(v) => setRow('offhireRows', i, { bunkers: r.bunkers.map((x, n) => (n === j ? { ...x, bunkerId: v } : x)) })} options={gradeOptions} disabled={dis} />
                        <Input value={b.qty} onChange={(v) => setRow('offhireRows', i, { bunkers: r.bunkers.map((x, n) => (n === j ? { ...x, qty: v } : x)) })} disabled={dis} className={styles.num} />
                        <Input value={b.price} onChange={(v) => setRow('offhireRows', i, { bunkers: r.bunkers.map((x, n) => (n === j ? { ...x, price: v } : x)) })} disabled={dis} className={styles.num} />
                        <Input value={fmt(readOnlyView ? b.amount : calc?.bunkers?.[j]?.amount ?? 0)} readOnly className={styles.num} />
                      </div>
                    ))}
                    {!dis ? (
                      <div className={styles.actions}>
                        <button type="button" className={styles.btn} onClick={() => setRow('offhireRows', i, { bunkers: [...r.bunkers, bunker()] })}>Add Bunkers</button>
                        <button type="button" className={`${styles.btn} ${styles.btnDanger}`} onClick={() => set({ offhireRows: m.offhireRows.filter((_, n) => n !== i) })}>Remove</button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
              {!dis ? <button type="button" className={styles.btn} onClick={() => set({ offhireRows: [...m.offhireRows, offRow(ctx.estDailyHire)] })}>Add Off-Hire</button> : null}
            </>
          ) : null}
        </div>

        {bunkerBlock('bunkerDelRows', 'chkDelivery', 'Delivery Bunkers', 'bunkerDelRows')}
        {bunkerBlock('bunkerRedelRows', 'chkRedelivery', 'Re-Delivery Bunkers', 'bunkerRedelRows')}
        {bunkerBlock('bunkerOverRows', 'chkOverconsp', 'Bunker Over Consumption as per Weather Routing', 'bunkerOverRows')}

        <div className={styles.section}>
          <div className={styles.sectionTitle}>Hold Cleaning</div>
          {m.holdRows.map((r, i) => (
            // eslint-disable-next-line react/no-array-index-key
            <div key={i} className={`${styles.row} ${styles.rowHold}`}>
              {dis ? <span /> : <button type="button" className={styles.x} onClick={() => delRow('holdRows', i, () => ({ description: '', amount: '' }))}>x</button>}
              <Input value={r.description} onChange={(v) => setRow('holdRows', i, { description: v })} disabled={dis} />
              <Input value={r.amount} onChange={(v) => setRow('holdRows', i, { amount: v })} disabled={dis} className={styles.num} />
            </div>
          ))}
          {!dis ? <button type="button" className={styles.btn} onClick={() => addRow('holdRows', () => ({ description: '', amount: '' }))}>Add New</button> : null}
        </div>

        <div className={styles.section}>
          <div className={styles.sectionTitle}>On/Off hire survey</div>
          {m.surveyRows.map((r, i) => (
            // eslint-disable-next-line react/no-array-index-key
            <div key={i} className={`${styles.row} ${styles.rowSurvey}`}>
              {dis ? <span /> : <button type="button" className={styles.x} onClick={() => delRow('surveyRows', i, () => ({ description: '', amount: '', chkOwnerAcc: false }))}>x</button>}
              <Input value={r.description} onChange={(v) => setRow('surveyRows', i, { description: v })} disabled={dis} />
              <label className={styles.chk}>
                <input type="checkbox" checked={Boolean(r.chkOwnerAcc)} disabled={dis} onChange={(e) => setRow('surveyRows', i, { chkOwnerAcc: e.target.checked })} />
                On Owner&apos;s Account
              </label>
              <Input value={r.amount} onChange={(v) => setRow('surveyRows', i, { amount: v })} disabled={dis} className={styles.num} />
            </div>
          ))}
          {!dis ? <button type="button" className={styles.btn} onClick={() => addRow('surveyRows', () => ({ description: '', amount: '', chkOwnerAcc: false }))}>Add</button> : null}
        </div>

        <div className={styles.totals}>
          <strong>Final Amount ({ctx.currency}) to invoice</strong><Input value={fmt(t.finalAmount)} readOnly className={styles.num} />
        </div>

        <div className={styles.section}>
          <div className={styles.sectionTitle}>GST/VAT Applicable</div>
          <div className={styles.grid}>
            <label className={styles.chk}>
              <input type="radio" name="taxApp" checked={taxOn} disabled={dis} onChange={() => set({ tax: { ...m.tax, applicable: 1 } })} /> Yes
              <input type="radio" name="taxApp" checked={!taxOn} disabled={dis} onChange={() => set({ tax: { ...m.tax, applicable: 2 } })} /> No
            </label>
            {taxOn ? (
              <label className={styles.chk}>
                <input type="radio" name="taxType" checked={gst} disabled={dis} onChange={() => set({ tax: { ...m.tax, type: 1 } })} /> GST
                <input type="radio" name="taxType" checked={!gst} disabled={dis} onChange={() => set({ tax: { ...m.tax, type: 2 } })} /> VAT
              </label>
            ) : null}
          </div>
          {taxOn && gst ? (
            <div className={styles.grid}>
              {[['sgst', 'SGST %', 'sgstAmount'], ['cgst', 'CGST %', 'cgstAmount'], ['igst', 'IGST %', 'igstAmount']].map(([k, label, amt]) => (
                <FieldBox key={k} label={label}>
                  <Input
                    value={m.tax[k]}
                    disabled={dis || (k === 'igst' ? num(m.tax.sgst) > 0 || num(m.tax.cgst) > 0 : num(m.tax.igst) > 0)}
                    onChange={(v) => set({ tax: { ...m.tax, [k]: v } })}
                  />
                  <Input value={fmt(t[amt])} readOnly className={styles.num} />
                </FieldBox>
              ))}
            </div>
          ) : null}
          {taxOn && !gst ? (
            <div className={styles.grid}>
              <FieldBox label="VAT %">
                <Input value={m.tax.vat} onChange={(v) => set({ tax: { ...m.tax, vat: v } })} disabled={dis} />
                <Input value={fmt(t.vatAmount)} readOnly className={styles.num} />
              </FieldBox>
            </div>
          ) : null}
        </div>

        <div className={styles.totals}>
          {ctx.existingInvoices.map((inv) => (
            <React.Fragment key={inv.invoiceId}>
              <span>{`(${inv.invoiceNo})(${inv.invoiceDate})`}</span><Input value={fmt(inv.pAmt)} readOnly className={styles.num} />
            </React.Fragment>
          ))}
          <strong>Amount Payable (After TAX)</strong><Input value={fmt(t.netPayable)} readOnly className={styles.num} />
          {t.hasPreviousAdjustment ? (
            <>
              <span>Previous Adjustment</span><Input value={fmt(t.previousAdjustment)} readOnly className={styles.num} />
              <span>Amount Payable(After Previous Adjustment)</span><Input value={fmt(t.payableAfterPreviousAdjustment)} readOnly className={styles.num} />
            </>
          ) : null}
          <strong>Balance to Shipowner({ctx.currency}) :</strong><Input value={fmt(t.balanceToOwner)} readOnly className={styles.num} />
        </div>

        <fieldset className={styles.section}>
          <legend className={styles.label}>Invoice</legend>
          <label className={styles.chk}>
            <input type="radio" name="payStatus" checked={m.paymentStatus === 'payment_hold'} disabled={dis} onChange={() => set({ paymentStatus: 'payment_hold' })} /> Invoice Hold
            <input type="radio" name="payStatus" checked={m.paymentStatus === 'payment_payable'} disabled={dis} onChange={() => set({ paymentStatus: 'payment_payable' })} /> Invoice Payable
          </label>
        </fieldset>

        {!readOnlyView ? (
          <FieldBox label="Level 1 Approver">
            <select
              multiple
              className={styles.select}
              value={m.selApprovers}
              disabled={dis}
              onChange={(e) => set({ selApprovers: [...e.target.selectedOptions].map((o) => o.value) })}
            >
              {ctx.approvers.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </FieldBox>
        ) : null}

        {buttons.length ? (
          <div className={styles.actions}>
            {buttons.map((b) => (
              <Button key={b.label} variant={b.variant} label={b.label} disabled={saving} onClick={() => submit(b.status)} />
            ))}
          </div>
        ) : null}
      </section>

      <section className={styles.card}>
        <h2 className={styles.cardTitle}>Saved Hire Invoices</h2>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>#</th><th>TC No</th><th>Invoice Date</th><th>Invoice Type</th><th>Due Date</th><th>Invoice No.</th>
              <th>Hire Days</th><th>Invoice Amount</th><th>Generate PDF</th><th>Payment</th><th>Attachment</th>
              {ctx.auth.isMgmtUser ? <><th>Open</th><th>Delete</th></> : null}
              <th>Cancel</th>
            </tr>
          </thead>
          <tbody>
            {ctx.existingInvoices.length === 0 ? (
              <tr><td colSpan={14} className={styles.cancelled}>Sorry , currently zero(0) records added.</td></tr>
            ) : ctx.existingInvoices.map((inv) => (
              <tr key={inv.invoiceId}>
                <td>{inv.index}.</td>
                <td>{inv.tcNo}</td>
                <td>{inv.invoiceDate}</td>
                <td>{inv.invoiceType}</td>
                <td>{inv.dueDate}</td>
                <td><Link to={appPath(`/internal-user/vc/ops-tc/hire-invoice?comid=${comId}&page=${page}&randomid=${ctx.randomId}&invoiceid=${inv.invoiceId}`)} reloadDocument>{inv.invoiceNo}</Link></td>
                <td>{inv.hireDays.total}{inv.hireDays.ranges.map((r) => <div key={r}>{r}</div>)}</td>
                <td>{fmt(inv.amount)}</td>
                <td><button type="button" className={styles.btn} onClick={() => downloadTcHireInvoicePdf(inv.invoiceId).catch((e) => fail(e.message))}>Generate PDF</button></td>
                <td>{inv.canReceivePayment ? <button type="button" className={styles.btn} onClick={() => setPayFor(inv)}>{inv.paymentLabel}</button> : null}</td>
                <td className={styles.links}>{inv.upload.map((f) => <a key={f.file} href={`/attachment/${f.file}`} target="_blank" rel="noreferrer">{f.name}</a>)}</td>
                {ctx.auth.isMgmtUser ? (
                  <>
                    <td>{inv.canOpen ? <button type="button" className={`${styles.btn} ${styles.btnDanger}`} onClick={() => act(() => reopenTcHireInvoice(inv.invoiceId), 'Hire Invoice reopened.')}>Open</button> : null}</td>
                    <td>{inv.canDelete ? <button type="button" className={styles.x} title="Delete Entry" onClick={() => act(() => deleteTcHireInvoice(inv.invoiceId), 'Hire Invoice deleted successfully', 'Are you sure you want to delete this statement permanently?')}>x</button> : null}</td>
                  </>
                ) : null}
                <td>
                  {inv.canCancel
                    ? <button type="button" className={`${styles.btn} ${styles.btnDanger}`} onClick={() => act(() => cancelTcHireInvoice(inv.invoiceId), 'Hire Invoice cancelled.', 'Are you sure you want to cancel this entry permanently?')}>Cancel</button>
                    : <span className={styles.cancelled}>Cancelled</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {payFor ? (
        <PaymentModal
          invoice={payFor}
          onClose={() => setPayFor(null)}
          onSaved={() => { setPayFor(null); setFlash('Hire Invoice added/updated successfully.'); load(); }}
        />
      ) : null}
    </div>
  );
}
