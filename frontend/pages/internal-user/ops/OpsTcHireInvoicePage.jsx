import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AttachmentDropzone,
  Button,
  CardSelect,
  DmyDateInput,
  Field,
  LoadingOverlay,
  RowAddButton,
  RowDelButton,
  TableScrollCue,
  useAlert,
  useConfirm,
} from '@bainbridge/shared-ui';
import { appPath, attachmentUrl } from '@bainbridge/shared-routing';
import { formatAmount, isNegativeAmount } from '../../../utils/amountFormat.js';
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
import CountryMultiSelect from '../masters/port-cost-type/CountryMultiSelect.jsx';
import OpsVcBackHeaderActions from './OpsVcBackHeaderActions.jsx';
import SavedAttachmentLinks, { savedAttachments } from './SavedAttachmentLinks.jsx';
import VoyageOpsHeading from './VoyageOpsHeading.jsx';
import styles from './OpsVcHireStatementPage.module.css';
import tc from './OpsTcFinanceForms.module.css';
import { OvalToggle, PaymentStatusSwitch, RouteChips, TaxApplySwitch, useStickySummary } from './tcFinanceUi.jsx';

const SOC = { label: 'SOC', href: appPath('/internal-user/vc') };
const TC_OPS = { label: 'TC Ops', href: appPath('/internal-user/vc/ops-tc/in-ops-glance') };

// Display-only amounts: same 2-decimal rounding as before, with thousands separators.
const fmt = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? '' : formatAmount(v));
const negClass = (value) => (isNegativeAmount(value) ? ` ${tc.negative}` : '');
const num = (v) => { const n = Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
const today = () => {
  const d = new Date();
  return `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
};
const line = () => ({ orcId: '', description: '', amount: '' });
const adj = () => ({ orcId: '', fixtureNo: '', vessel: '', description: '', amount: '' });
const bunker = () => ({ bunkerId: '', qty: '', price: '' });
const hold = () => ({ description: '', amount: '' });
const survey = () => ({ description: '', amount: '', chkOwnerAcc: false });
const offRow = (rate) => ({
  reason: '', offFrom: '', offTo: '', percent: '100', days: '', rate: String(rate ?? ''), bunkers: [bunker()],
});

function Card({ num: n, title, children, className = '' }) {
  return (
    <section className={`${styles.card} ${className}`}>
      <div className={styles.cardHead}>
        <span className={styles.cardNum}>{n}</span>
        <div className={styles.cardTitle}>{title}</div>
      </div>
      <div className={styles.cardBody}>{children}</div>
    </section>
  );
}

function Input({ value, onChange, disabled, readOnly, placeholder, style }) {
  return (
    <input
      className={`${styles.input}${readOnly ? negClass(value) : ''}`}
      style={style}
      value={value ?? ''}
      disabled={disabled}
      readOnly={readOnly}
      placeholder={placeholder}
      onChange={onChange ? (e) => onChange(e.target.value) : undefined}
    />
  );
}

/**
 * Select over { value, label } options. Option ids are made unique (index + value) because cost types
 * repeat LASER_CODE values and include blanks; the emitted value is still the original option value.
 */
function Select({ value, options, onChange, disabled, label }) {
  const list = [{ id: '', name: 'Select' }, ...options.map((o, i) => ({ id: `${i}|${o.value}`, name: o.label }))];
  const hit = options.findIndex((o) => String(o.value) === String(value ?? ''));
  let selected = '';
  if (value !== '' && value != null) selected = hit >= 0 ? `${hit}|${options[hit].value}` : String(value);
  const pick = (id) => {
    const m = /^(\d+)\|/.exec(id || '');
    if (!m) { onChange(id || ''); return; }
    onChange(String(options[Number(m[1])].value));
  };
  return (
    <div className={styles.cardSelect}>
      <CardSelect value={selected} options={list} placeholder="Select" ariaLabel={label} align="start" disabled={disabled} onChange={pick} />
    </div>
  );
}

/** One grid row: cells, then remove / add icon buttons (null hides a button). */
function Row({ cols, style, children, onDel, onAdd }) {
  return (
    <div className={`${styles.adjRow} ${cols || ''}`} style={style}>
      {children}
      <div className={styles.rowActions}>
        {onDel ? <RowDelButton title="Remove row" onClick={onDel} /> : null}
        {onAdd ? <RowAddButton title="Add row" onClick={onAdd} /> : null}
      </div>
    </div>
  );
}

function TotalLine({ label, value }) {
  return (
    <div className={styles.totalStrip} style={{ marginTop: 8, paddingTop: 8 }}>
      <span className={styles.tsl}>{label}</span>
      <span className={`${styles.tsv}${negClass(value)}`} style={{ minWidth: 130, textAlign: 'right' }}>{value}</span>
    </div>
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
  // Each receipt is stored to the cent, so the total is the sum of the rounded rows.
  const total = rows.reduce((s, r) => s + Math.round(num(r.amount) * 100) / 100, 0);
  const set = (i, patch) => setRows((prev) => prev.map((r, n) => (n === i ? { ...r, ...patch } : r)));
  const submit = async (e) => {
    e.preventDefault();
    if (!rows.some((r) => r.date && r.amount !== '')) { fail('Enter at least one payment date and amount.'); return; }
    const partial = rows.findIndex((r) => (r.date || String(r.amount ?? '').trim() !== '') && !(r.date && num(r.amount)));
    if (partial >= 0) { fail(`Enter both a payment date and an amount on row ${partial + 1}, or remove it.`); return; }
    setSaving(true);
    try {
      await receiveTcHireInvoicePayment(invoice.invoiceId, { remarks, rows, existing, files });
      onSaved();
    } catch (err) { fail(err.message); } finally { setSaving(false); }
  };
  return (
    <div className={styles.modalBackdrop}>
      <div className={styles.modal} style={{ width: 'min(760px, 100%)', maxHeight: '90vh', overflow: 'auto' }}>
        <h3>{invoice.paymentLabel} - {invoice.invoiceNo}</h3>
        <form onSubmit={submit}>
          <div className={styles.modalField}><label>Invoice Amount</label><input readOnly value={fmt(invoice.amount)} /></div>
          <div className={styles.modalField}><label>Main Remarks</label><input value={remarks} onChange={(e) => setRemarks(e.target.value)} /></div>
          <div className={styles.tableWrap}>
            <table className={styles.historyTable} style={{ minWidth: 0 }}>
              <thead><tr><th>#</th><th>Payment Date</th><th>Payment Remarks</th><th>Payment Received</th><th /></tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    <td>{i + 1}</td>
                    <td className={styles.dateCell}><DmyDateInput id={`pd${i}`} className={styles.input} value={r.date} onChange={(v) => set(i, { date: v })} /></td>
                    <td><Input value={r.remarks} onChange={(v) => set(i, { remarks: v })} /></td>
                    <td><Input value={r.amount} onChange={(v) => set(i, { amount: v })} /></td>
                    <td>
                      <div className={styles.rowActions}>
                        {rows.length > 1 ? <RowDelButton title="Remove row" onClick={() => setRows(rows.filter((_, n) => n !== i))} /> : null}
                        {i === rows.length - 1 ? <RowAddButton title="Add" onClick={() => setRows([...rows, { date: '', remarks: '', amount: '' }])} /> : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={styles.modalField} style={{ marginTop: 12 }}><label>Total Payment Received</label><input readOnly value={fmt(total)} /></div>
          {existing.length ? (
            <div className={styles.docLinks}>
              {existing.map((f) => (
                <div key={f.file} className={styles.docChip}>
                  <span className={styles.docChipName}><a href={attachmentUrl(f.file)} target="_blank" rel="noreferrer">{f.name}</a></span>
                  <span className={styles.docChipActs}>
                    <button type="button" onClick={() => setExisting(existing.filter((x) => x.file !== f.file))}>Remove</button>
                  </span>
                </div>
              ))}
            </div>
          ) : null}
          <div className={styles.modalField} style={{ marginTop: 12 }}><label>Attachments</label><input type="file" multiple onChange={(e) => setFiles([...e.target.files])} /></div>
          <div className={styles.modalActions}>
            <Button type="button" variant="outline" label="Cancel" onClick={onClose} />
            <Button type="submit" variant="primary" label={saving ? 'Saving…' : 'Submit'} disabled={saving} />
          </div>
        </form>
      </div>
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
    // Rows saved before 9 Dec hold the vessel name; Legacy stores the vessel id. Map a matching name to its id.
    ['adjAddRows', 'adjSubRows'].forEach((k) => {
      model[k] = model[k].map((r) => {
        const f = (data.fixtures || []).find((x) => x.id === r.fixtureNo);
        return f?.vesselId && r.vessel && r.vessel === f.vesselName ? { ...r, vessel: f.vesselId } : r;
      });
    });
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
  const summary = useStickySummary(Boolean(ctx && m));

  if (!ctx || !m) {
    return (
      <div className={`zafira-page ${styles.page} ${tc.root}`}>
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

  // The drop zone lists trimmed file names, so compare trimmed (a stored "a.pdf, b.pdf" still removes b.pdf).
  const removeUpload = (file) => {
    const files1 = String(m.upload || '').split(',');
    const names = String(m.uploadName || '').split(',');
    const keep = files1.map((f, i) => [f, names[i]]).filter(([f]) => f.trim() !== file);
    set({ upload: keep.map((k) => k[0]).join(','), uploadName: keep.map((k) => k[1] ?? '').join(',') });
  };
  const uploads = savedAttachments(m.upload, m.uploadName);

  const check = (label, checked, onChange) => (
    <label className={styles.checkItem}>
      <input type="checkbox" checked={checked} disabled={dis} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );

  const otherRows = (key, title) => (
    <>
      <div className={styles.subhead}>{title}</div>
      <div className={`${styles.adjHead} ${styles.colsOthless}`}><span>Cost Type</span><span>Description</span><span>Amount</span><span /></div>
      {m[key].map((r, i) => (
        <Row
          key={i}
          cols={styles.colsOthless}
          onDel={dis ? null : () => delRow(key, i, line)}
          onAdd={dis || i !== m[key].length - 1 ? null : () => addRow(key, line)}
        >
          <Select value={r.orcId} options={costOptions} disabled={dis} label={`${title} cost type`} onChange={(v) => setRow(key, i, { orcId: v })} />
          <textarea className={`${styles.textarea} ${styles.textareaSmall}`} rows={2} placeholder="Description..." value={r.description ?? ''} disabled={dis} onChange={(e) => setRow(key, i, { description: e.target.value })} />
          <Input value={r.amount} onChange={(v) => setRow(key, i, { amount: v })} disabled={dis} placeholder="Amount" />
        </Row>
      ))}
    </>
  );

  const adjRows = (key, title) => (
    <>
      <div className={styles.subhead}>{title}</div>
      <div className={`${styles.adjHead} ${styles.colsAdjustment}`}><span>Cost Type</span><span>Fixture No</span><span>Vessel</span><span>Description</span><span>Amount</span><span /></div>
      {m[key].map((r, i) => {
        // Legacy getVessel (hireinvoicetc.php:611, options.php:3746): the fixture's own vessel,
        // already selected, is the only option. Older rows saved a vessel name; keep showing it.
        const fixture = ctx.fixtures.find((f) => f.id === r.fixtureNo);
        const vesselOpts = fixture?.vesselId ? [{ value: fixture.vesselId, label: fixture.vesselName || fixture.vesselId }] : [];
        if (r.vessel && !vesselOpts.some((o) => o.value === r.vessel)) vesselOpts.push({ value: r.vessel, label: r.vessel });
        return (
          <Row
            key={i}
            cols={styles.colsAdjustment}
            onDel={dis ? null : () => delRow(key, i, adj)}
            onAdd={dis || i !== m[key].length - 1 ? null : () => addRow(key, adj)}
          >
            <Select value={r.orcId} options={costOptions} disabled={dis} label="Cost type" onChange={(v) => setRow(key, i, { orcId: v })} />
            <Select value={r.fixtureNo} options={fixtureOptions} disabled={dis} label="Fixture no" onChange={(v) => setRow(key, i, { fixtureNo: v, vessel: ctx.fixtures.find((f) => f.id === v)?.vesselId || '' })} />
            <Select
              value={r.vessel}
              onChange={(v) => setRow(key, i, { vessel: v })}
              options={vesselOpts}
              disabled={dis}
              label="Vessel"
            />
            <textarea className={`${styles.textarea} ${styles.textareaSmall}`} rows={2} value={r.description ?? ''} disabled={dis} onChange={(e) => setRow(key, i, { description: e.target.value })} />
            <Input value={r.amount} onChange={(v) => setRow(key, i, { amount: v })} disabled={dis} />
          </Row>
        );
      })}
    </>
  );

  const bunkerHead = (
    <div className={`${styles.adjHead} ${styles.colsBunker}`}><span>Bunker Grade</span><span>Qty (MT)</span><span>Price (USD)</span><span>Amount (USD)</span><span /></div>
  );

  const bunkerBlock = (key, flagKey, title, totalKey) => (
    <>
      {check(title, Boolean(m[flagKey]), (v) => set({ [flagKey]: v }))}
      {m[flagKey] ? (
        <div className={styles.checkPanel}>
          {bunkerHead}
          {m[key].map((r, i) => (
            <Row
              key={i}
              cols={styles.colsBunker}
              onDel={dis || key !== 'bunkerOverRows' ? null : () => delRow(key, i, bunker)}
              onAdd={key === 'bunkerOverRows' && !dis && i === m[key].length - 1 ? () => addRow(key, bunker) : null}
            >
              <Select value={r.bunkerId} options={gradeOptions} disabled={dis} label="Bunker grade" onChange={(v) => setRow(key, i, { bunkerId: v })} />
              <Input value={r.qty} onChange={(v) => setRow(key, i, { qty: v })} disabled={dis} />
              <Input value={r.price} onChange={(v) => setRow(key, i, { price: v })} disabled={dis} />
              <Input value={fmt(readOnlyView ? r.amount : t[totalKey]?.[i]?.amount ?? r.amount)} readOnly />
            </Row>
          ))}
        </div>
      ) : null}
    </>
  );

  const rateOptions = (ctx.offhireRateOptions || []).map((r) => ({ value: String(r), label: String(r) }));
  const bankRows = (p, labels) => (
    <div className={styles.hdGrid} style={{ marginTop: 10 }}>
      {labels.map(([label, key]) => (
        <div key={key} className={styles.hdRow}><span className={styles.hdLabel}>{label}</span><span className={styles.hdVal}>{p[key] || '-'}</span></div>
      ))}
    </div>
  );

  return (
    <div className={`zafira-page ${styles.page} ${tc.root}`}>
      <VoyageOpsHeading
        title="Hire Invoice"
        contractType="TC Hire Invoice"
        voyageNo={ctx.tcNo}
        vesselName={[ctx.vesselName, ctx.charterer?.name].filter(Boolean).join(' · ')}
        worksheetHref={worksheetHref}
        breadcrumbs={[SOC, TC_OPS, { label: 'Contract Finance', href: backHref }]}
        currentPage="Hire Invoice"
      />
      <OpsVcBackHeaderActions backHref={backHref} disabled={saving} />
      {(loading || saving) ? <LoadingOverlay show label={saving ? 'Saving…' : 'Loading hire invoice…'} /> : null}
      {flash ? <div className={styles.infoBox}>{flash}</div> : null}
      {readOnlyView ? (
        <div className={styles.infoBox}>
          Viewing saved invoice {m.invoiceNo} (read only).{' '}
          <Link className={styles.idLink} to={appPath(`/internal-user/vc/ops-tc/hire-invoice?comid=${comId}&page=${page}&randomid=${ctx.randomId}`)} reloadDocument>Back to form</Link>
        </div>
      ) : null}
      {ctx.accrualLocked && !ctx.hasDraft ? <div className={styles.infoBox}>An approved Accrual invoice exists; the creation form is hidden.</div> : null}
      <div className={styles.pageHead}>
        <div className={styles.pageSub}>
          {ctx.cpDate ? <span>CP <b>{ctx.cpDate}</b></span> : null}
          <RouteChips cls={styles} ports={[ctx.delPort, ctx.redelPort]} />
          {ctx.hasDraft ? <span>(LAST UPDATED BY/TIME) <b>{[m.lastUpdatedBy, m.lastUpdatedAt].filter(Boolean).join(' - ')}</b></span> : null}
        </div>
        {ctx.hasDraft ? (
          <div className={styles.histActions}>
            <Button variant="outline" label="Generate PDF" onClick={() => downloadTcHireInvoicePdf(m.invoiceId).catch((e) => fail(e.message))} />
          </div>
        ) : null}
      </div>

      <Card num="1" title="TC Hire Invoice Creation">
        <div className={styles.sdGrid}>
          <div className={styles.sdLeft}>
            <div className={styles.stripCard}>
              <div className={styles.stripLabel}>Invoicing Company</div>
              <div className={styles.stripControl}>
                <Select value={m.shipOwner} onChange={(v) => set({ shipOwner: v })} disabled={dis} label="Invoicing Company" options={ctx.owners.map((o) => ({ value: o.id, label: o.name }))} />
              </div>
            </div>
            <div className={`${styles.stripCard} ${styles.bankStrip}`}>
              <div className={styles.stripLabel}>Vendor (Manual)</div>
              <textarea className={styles.textarea} rows={4} value={m.manualVendorName ?? ''} disabled={dis} onChange={(e) => set({ manualVendorName: e.target.value })} />
            </div>
          </div>
          <div className={styles.sdRight}>
            <div className={styles.infoBox}>
              <div className={styles.ibTitle}>To</div>
              <div className={styles.ibSub}>{ctx.charterer?.address || '-'}</div>
            </div>
            <div className={styles.stripCard} style={{ alignItems: 'flex-start' }}>
              <div style={{ width: '100%' }}>
                <div className={styles.stripLabel}>Hire Details</div>
                <div className={styles.hdGrid}>
                  {[['TC No.', ctx.tcNo], ['Vessel', ctx.vesselName], ['CP Date', ctx.cpDate], ['DEL', ctx.delPort], ['RE DEL', ctx.redelPort]].map(([label, value]) => (
                    <div key={label} className={styles.hdRow}><span className={styles.hdLabel}>{label}</span><span className={styles.hdVal}>{value || '-'}</span></div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </Card>

      <Card num="2" title="Invoice & Hire Details">
        <div className={styles.s2Fields}>
        <div className={styles.grid2}>
          <Field id="invType" label="Invoice Type" className={styles.field}>
            <Select value={m.invoiceType} onChange={onType} disabled={dis} label="Invoice Type" options={ctx.invoiceTypes.map((o) => ({ value: o.id, label: o.name }))} />
          </Field>
          <Field id="attn" label="Attn" className={styles.field}><Input value={m.attn} onChange={(v) => set({ attn: v })} disabled={dis} /></Field>
          <Field id="invNo" label="Invoice Number" className={styles.field}><Input value={m.invoiceNo} readOnly /></Field>
          <Field id="invDate" label="Invoice Date" className={styles.field}><DmyDateInput id="invDate" value={m.invoiceDate} onChange={(v) => set({ invoiceDate: v })} disabled={dis} /></Field>
          <Field id="dueDate" label="Due Date" className={styles.field}><DmyDateInput id="dueDate" value={m.dueDate} onChange={(v) => set({ dueDate: v })} disabled={dis} /></Field>
          <Field id="xr" label="Exchange Rate" className={styles.field}><Input value={m.exchangeRate} onChange={(v) => set({ exchangeRate: v })} disabled={dis} /></Field>
          <Field id="xd" label="Exchange Date" className={styles.field}><DmyDateInput id="xd" value={m.exchangeDate} onChange={(v) => set({ exchangeDate: v })} disabled={dis} /></Field>
          <Field id="xc" label="Exchange To Currency" className={styles.field}>
            <Select value={m.exchangeCurrency} onChange={(v) => set({ exchangeCurrency: v })} disabled={dis} label="Exchange To Currency" options={ctx.currencies.map((o) => ({ value: o.id, label: o.name }))} />
          </Field>
          <Field id="del" label="Delivery Date" className={styles.field}><Input value={ctx.deliveryDate} readOnly /></Field>
          <Field id="redel" label="Re Delivery Date" className={styles.field}><Input value={ctx.redeliveryDate} readOnly /></Field>
          <Field id="pt" label="Payment Terms" className={styles.field}><Input value={m.paymentTerms} onChange={(v) => set({ paymentTerms: v })} disabled={dis} /></Field>
        </div>
        <Field id="desc" label="Description" className={styles.field}>
          <textarea className={`${styles.textarea} ${styles.textareaSmall}`} rows={2} value={m.description ?? ''} disabled={dis} onChange={(e) => set({ description: e.target.value })} />
        </Field>
        </div>
        <div className={styles.subhead}>{!negative ? 'Banking Details' : 'Banking Details (Charterer)'}</div>
        {!negative ? (
          <>
            <Select value={m.bankingId} onChange={(v) => set({ bankingId: v })} disabled={dis} label="Banking Details" options={ctx.companyBanks.map((b) => ({ value: b.id, label: b.name }))} />
            {bankPick ? bankRows(bankPick, [
              ['Address', 'address'], ['Beneficiary A/C No.', 'accountNo'], ['Beneficiary Bank', 'bank'], ['Bank Address', 'bankAddress'],
              ['Swift', 'swiftCode'], ['IBAN No.', 'ibanNo'], ['FED ABA', 'fedAba'],
              ['CORRESPONDENT Bank Name', 'correspondentBankName'], ['Address', 'correspondentAddress'],
              ['Account Number', 'correspondentAccountNo'], ['Swift Code', 'correspondentSwiftCode'],
            ]) : null}
          </>
        ) : (
          <>
            <Select value={m.vendorBank} onChange={(v) => set({ vendorBank: v })} disabled={dis} label="Banking Details (Charterer)" options={ctx.vendorBanks.map((b) => ({ value: b.id, label: b.name }))} />
            {vendorPick ? bankRows(vendorPick, [
              ['Address', 'address'], ['Account No.', 'accountNo'], ['Bank', 'bank'], ['Bank Address', 'bankAddress'],
              ['Swift', 'swiftCode'], ['IBAN No.', 'ibanNo'],
            ]) : null}
          </>
        )}
      </Card>

      <Card num="3" title="Hire Calculations">
        <div className={styles.s3StatsRow}>
          <Field id="tth" label={`Total TC Hire (${ctx.currency})`} className={styles.field}><Input readOnly value={fmt(ctx.totalTcHire)} /></Field>
        </div>
        <TableScrollCue className={styles.tableWrap}>
          <table className={`${styles.hireDaysTable} ${tc.hireDaysTable}`}>
            <thead><tr><th>HIRE DAYS</th><th>Hire (USD/Day)</th><th>Hire From</th><th>Hire To</th><th>Hire Day</th><th>Hire (USD)</th></tr></thead>
            <tbody>
              {m.hireRows.map((r, i) => (
                <tr key={r.randomId}>
                  <td><Input readOnly value={r.totalDays} /></td>
                  <td><Input readOnly value={fmt(r.rate)} /></td>
                  <td className={styles.dateCell}><DmyDateInput id={`hf${i}`} enableTime className={styles.input} value={r.from} disabled /></td>
                  <td className={styles.dateCell}>
                    <DmyDateInput id={`ht${i}`} enableTime className={styles.input} value={r.to} disabled={dis} onChange={(v) => setRow('hireRows', i, { to: v })} />
                  </td>
                  <td><Input readOnly value={Number(readOnlyView ? r.invDays : tp?.[i]?.invDays ?? 0).toFixed(5)} /></td>
                  <td><Input readOnly value={fmt(readOnlyView ? r.invHire : tp?.[i]?.invHire ?? 0)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScrollCue>
        <TotalLine label="Total Hire for this Invoice" value={fmt(t.totalHire)} />
      </Card>

      <Card num="4" title="Adjustments">
        {adjRows('adjAddRows', 'Add Adjustment')}

        <div className={styles.subhead}>Other Add</div>
        <div className={styles.inlineHeadRow} style={{ marginTop: 0 }}>
          <OvalToggle cls={styles} on={Boolean(m.chkBallastBonus)} disabled={dis} label="Ballast Bonus" onToggle={() => set({ chkBallastBonus: !m.chkBallastBonus })}>
            {m.chkBallastBonus ? <Input value={fmt(ctx.ballastBonus)} readOnly /> : null}
          </OvalToggle>
        </div>
        <div className={styles.grid2}>
          <Field id="cve" label={`CVE (${ctx.currency})`} className={styles.field}><Input value={m.cveMonth} onChange={(v) => set({ cveMonth: v })} disabled={dis} /></Field>
          <Field id="cveAmt" label="CVE Amount" className={styles.field}><Input value={fmt(t.cveAmount)} readOnly /></Field>
        </div>
        {otherRows('addRows', 'Others (Add)')}

        {adjRows('adjSubRows', 'Less Adjustment')}

        <div className={styles.subhead}>Other Less</div>
        <div className={styles.grid2}>
          <Field id="ac" label="Address Commission (%)" className={styles.field}><Input value={m.addrCommPer} onChange={(v) => set({ addrCommPer: v })} disabled={dis} /></Field>
          <Field id="acAmt" label="Address Commission Amount" className={styles.field}><Input value={fmt(t.addrCommAmount)} readOnly /></Field>
          <Field id="bc" label="Broker Commission (%)" className={styles.field}><Input value={m.broCommPer} onChange={(v) => set({ broCommPer: v })} disabled={dis} /></Field>
          <Field id="bcAmt" label="Broker Commission Amount" className={styles.field}><Input value={fmt(t.broCommAmount)} readOnly /></Field>
        </div>
        {otherRows('subRows', 'Others (Less)')}
      </Card>

      <Card num="5" title="Off-Hire, Bunkers and Hold Cleaning">
        {check(`Off-hire (${ctx.currency})`, Boolean(m.chkOffhire), (v) => set({ chkOffhire: v }))}
        {m.chkOffhire ? (
          <div className={styles.checkPanel}>
            {m.offhireRows.map((r, i) => {
              const calc = t.offhireRows?.[i];
              const dated = Boolean(r.offFrom && r.offTo);
              const last = i === m.offhireRows.length - 1;
              const setBunkers = (bunkers) => setRow('offhireRows', i, { bunkers });
              return (
                <div key={i} style={{ borderBottom: '1px solid #e5eaee', paddingBottom: 8, marginBottom: 8 }}>
                  <div className={styles.offhireHead}><span>Off Hire Reason</span><span>From</span><span>To</span><span>%</span><span>Off Hire Days</span><span>Per Day</span><span>Amount</span><span /></div>
                  <div className={styles.offhireRow}>
                    <Input value={r.reason} onChange={(v) => setRow('offhireRows', i, { reason: v })} disabled={dis} />
                    <div className={styles.dateCell}><DmyDateInput id={`of${i}`} enableTime className={styles.input} value={r.offFrom} disabled={dis} onChange={(v) => setRow('offhireRows', i, { offFrom: v })} /></div>
                    <div className={styles.dateCell}><DmyDateInput id={`ot${i}`} enableTime className={styles.input} value={r.offTo} disabled={dis} onChange={(v) => setRow('offhireRows', i, { offTo: v })} /></div>
                    <Input value={r.percent} onChange={(v) => setRow('offhireRows', i, { percent: v })} disabled={dis} placeholder="%" />
                    <Input value={dated ? (calc?.days ?? r.days) : r.days} onChange={(v) => setRow('offhireRows', i, { days: v })} disabled={dis || dated} />
                    <Select value={String(r.rate)} onChange={(v) => setRow('offhireRows', i, { rate: v })} options={rateOptions} disabled={dis} label="Per Day" />
                    <Input value={fmt(readOnlyView ? r.amount : calc?.amount ?? 0)} readOnly />
                    <div className={styles.rowActions}>
                      {dis ? null : <RowDelButton title="Remove off-hire" onClick={() => set({ offhireRows: m.offhireRows.filter((_, n) => n !== i) })} />}
                      {!dis && last ? <RowAddButton title="Add Off-Hire" onClick={() => set({ offhireRows: [...m.offhireRows, offRow(ctx.estDailyHire)] })} /> : null}
                    </div>
                  </div>
                  {bunkerHead}
                  {r.bunkers.map((b, j) => (
                    <Row
                      key={j}
                      cols={styles.colsBunker}
                      onDel={dis ? null : () => setBunkers(r.bunkers.filter((_, n) => n !== j))}
                      onAdd={dis || j !== r.bunkers.length - 1 ? null : () => setBunkers([...r.bunkers, bunker()])}
                    >
                      <Select value={b.bunkerId} options={gradeOptions} disabled={dis} label="Bunker grade" onChange={(v) => setBunkers(r.bunkers.map((x, n) => (n === j ? { ...x, bunkerId: v } : x)))} />
                      <Input value={b.qty} onChange={(v) => setBunkers(r.bunkers.map((x, n) => (n === j ? { ...x, qty: v } : x)))} disabled={dis} />
                      <Input value={b.price} onChange={(v) => setBunkers(r.bunkers.map((x, n) => (n === j ? { ...x, price: v } : x)))} disabled={dis} />
                      <Input value={fmt(readOnlyView ? b.amount : calc?.bunkers?.[j]?.amount ?? 0)} readOnly />
                    </Row>
                  ))}
                  {!dis && r.bunkers.length === 0 ? (
                    <div className={styles.rowActions}><RowAddButton title="Add Bunkers" onClick={() => setBunkers([bunker()])} /></div>
                  ) : null}
                </div>
              );
            })}
            {!dis && m.offhireRows.length === 0 ? (
              <div className={styles.rowActions}><RowAddButton title="Add Off-Hire" onClick={() => set({ offhireRows: [offRow(ctx.estDailyHire)] })} /></div>
            ) : null}
          </div>
        ) : null}

        {bunkerBlock('bunkerDelRows', 'chkDelivery', 'Delivery Bunkers', 'bunkerDelRows')}
        {bunkerBlock('bunkerRedelRows', 'chkRedelivery', 'Re-Delivery Bunkers', 'bunkerRedelRows')}
        {bunkerBlock('bunkerOverRows', 'chkOverconsp', 'Bunker Over Consumption as per Weather Routing', 'bunkerOverRows')}

        <div className={styles.subhead}>Hold Cleaning</div>
        <div className={`${styles.adjHead} ${tc.colsHold}`}><span>Description</span><span>Amount</span><span /></div>
        {m.holdRows.map((r, i) => (
          <Row
            key={i}
            cols={tc.colsHold}
            onDel={dis ? null : () => delRow('holdRows', i, hold)}
            onAdd={dis || i !== m.holdRows.length - 1 ? null : () => addRow('holdRows', hold)}
          >
            <textarea className={`${styles.textarea} ${styles.textareaSmall}`} rows={1} value={r.description ?? ''} disabled={dis} onChange={(e) => setRow('holdRows', i, { description: e.target.value })} />
            <Input value={r.amount} onChange={(v) => setRow('holdRows', i, { amount: v })} disabled={dis} />
          </Row>
        ))}

        <div className={styles.subhead}>On/Off hire survey</div>
        <div className={`${styles.adjHead} ${tc.colsSurvey}`}><span>Description</span><span>Owner&apos;s Account</span><span>Amount</span><span /></div>
        {m.surveyRows.map((r, i) => (
          <Row
            key={i}
            cols={tc.colsSurvey}
            onDel={dis ? null : () => delRow('surveyRows', i, survey)}
            onAdd={dis || i !== m.surveyRows.length - 1 ? null : () => addRow('surveyRows', survey)}
          >
            <textarea className={`${styles.textarea} ${styles.textareaSmall}`} rows={1} value={r.description ?? ''} disabled={dis} onChange={(e) => setRow('surveyRows', i, { description: e.target.value })} />
            <label className={styles.ownerChk}>
              <input type="checkbox" checked={Boolean(r.chkOwnerAcc)} disabled={dis} onChange={(e) => setRow('surveyRows', i, { chkOwnerAcc: e.target.checked })} />
              On Owner&apos;s Account
            </label>
            <Input value={r.amount} onChange={(v) => setRow('surveyRows', i, { amount: v })} disabled={dis} />
          </Row>
        ))}
      </Card>

      <Card num="6" title="Tax & Previous Invoices">
        <TaxApplySwitch
          label="GST/VAT Applicable"
          applicable={taxOn}
          gst={gst}
          disabled={dis}
          onApplicable={(on) => set({ tax: { ...m.tax, applicable: on ? 1 : 2 } })}
          onType={(type) => set({ tax: { ...m.tax, type } })}
        />
        {taxOn && gst ? (
          <div className={styles.grid3} style={{ marginTop: 14 }}>
            {[['sgst', 'SGST %', 'sgstAmount'], ['cgst', 'CGST %', 'cgstAmount'], ['igst', 'IGST %', 'igstAmount']].map(([k, label, amt]) => (
              <Field key={k} id={`tax${k}`} label={label} className={styles.field}>
                <div className={tc.taxPair}>
                  <Input
                    value={m.tax[k]}
                    disabled={dis || (k === 'igst' ? num(m.tax.sgst) > 0 || num(m.tax.cgst) > 0 : num(m.tax.igst) > 0)}
                    onChange={(v) => set({ tax: { ...m.tax, [k]: v } })}
                  />
                  <Input value={fmt(t[amt])} readOnly />
                </div>
              </Field>
            ))}
          </div>
        ) : null}
        {taxOn && !gst ? (
          <div className={styles.grid3} style={{ marginTop: 14 }}>
            <Field id="taxvat" label="VAT %" className={styles.field}>
              <div className={tc.taxPair}>
                <Input value={m.tax.vat} onChange={(v) => set({ tax: { ...m.tax, vat: v } })} disabled={dis} />
                <Input value={fmt(t.vatAmount)} readOnly />
              </div>
            </Field>
          </div>
        ) : null}

        {ctx.existingInvoices.length ? (
          <>
            <div className={styles.subhead}>Previous Invoices</div>
            <div className={tc.prevList}>
              {ctx.existingInvoices.map((inv) => (
                <div key={inv.invoiceId} className={tc.prevRow}>
                  <span>({inv.invoiceNo})({inv.invoiceDate})</span>
                  <b className={negClass(inv.pAmt).trim()}>{fmt(inv.pAmt)}</b>
                </div>
              ))}
            </div>
          </>
        ) : null}
      </Card>

      {/* Spot pattern: the title scrolls with the page; the tiles dock to the bottom of the screen until their section is reached. */}
      <div ref={summary.headRef} className={styles.payableSummaryInPlaceHead}>
        <span className={styles.cardNum}>7</span>
        <div className={styles.cardTitle}>Payable Summary</div>
      </div>
      <section ref={summary.cardRef} className={[styles.card, styles.stickyPayableSummary, tc.noDockPhone, summary.stuck ? styles.stickyPayableSummaryStuck : ''].filter(Boolean).join(' ')}>
        <div className={`${styles.cardBody} ${styles.stickyPayableBody}`}>
          <div className={`${styles.summaryTiles} ${t.hasPreviousAdjustment ? tc.tiles4 : ''}`}>
            <div className={`${styles.tile} ${styles.tileNavy}`}><div className={styles.tlLabel}>Final Amount ({ctx.currency}) to invoice</div><div className={`${styles.tlVal}${isNegativeAmount(t.finalAmount) ? ` ${tc.negOnDark}` : ''}`}>{fmt(t.finalAmount)}</div></div>
            <div className={`${styles.tile} ${styles.tilePeach}`}><div className={styles.tlLabel}>Amount Payable (After TAX)</div><div className={`${styles.tlVal}${negClass(t.netPayable)}`}>{fmt(t.netPayable)}</div></div>
            {t.hasPreviousAdjustment ? (
              <>
                <div className={`${styles.tile} ${tc.tileGrey}`}><div className={styles.tlLabel}>Previous Adjustment</div><div className={`${styles.tlVal}${negClass(t.previousAdjustment)}`}>{fmt(t.previousAdjustment)}</div></div>
                <div className={`${styles.tile} ${tc.tileGrey}`}><div className={styles.tlLabel}>Amount Payable (After Previous Adjustment)</div><div className={`${styles.tlVal}${negClass(t.payableAfterPreviousAdjustment)}`}>{fmt(t.payableAfterPreviousAdjustment)}</div></div>
              </>
            ) : null}
          </div>
        </div>
      </section>

      <Card num="8" title="Documents & Approvals">
        <div className={styles.docsApprovalGrid}>
          <div className={styles.docsApprovalLeft}>
            <div className={styles.docLabel}>Documents</div>
            <AttachmentDropzone
              files={files}
              existing={uploads}
              readOnly={dis}
              onAddFiles={(added) => setFiles((current) => [...current, ...added])}
              onRemoveFile={(index) => setFiles((current) => current.filter((_, i) => i !== index))}
              onRemoveExisting={(item) => removeUpload(item.file)}
            />
          </div>
        <div className={styles.docsApprovalRight}>
          <div>
            <div className={styles.frLabel}>Invoice</div>
            <PaymentStatusSwitch value={m.paymentStatus} disabled={dis} payableLabel="Invoice Payable" holdLabel="Invoice Hold" onChange={(v) => set({ paymentStatus: v })} />
          </div>
          {!readOnlyView ? (
            <div className={`${styles.field} ${styles.approverField}`}>
              <label className={styles.fieldLabel}>Level 1 Approver</label>
              <CountryMultiSelect
                options={ctx.approvers || []}
                value={m.selApprovers || []}
                disabled={dis}
                onChange={(v) => set({ selApprovers: (v || []).map(String) })}
                placeholder="Choose Approver..."
                searchPlaceholder="Search approver..."
              />
            </div>
          ) : null}
          {buttons.length ? (
            <div className={styles.footerActions}>
              {buttons.map((b) => (
                <Button key={b.label} variant={b.variant} label={b.label} disabled={saving} onClick={() => submit(b.status)} />
              ))}
            </div>
          ) : null}
        </div>
        </div>
      </Card>

      <Card num="9" title="Saved Hire Invoices" className={styles.historyBody}>
        <TableScrollCue className={styles.tableWrap}>
          <table className={styles.historyTable}>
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
                <tr><td colSpan={14} className={styles.historyEmpty}>Sorry , currently zero(0) records added.</td></tr>
              ) : ctx.existingInvoices.map((inv) => (
                <tr key={inv.invoiceId}>
                  <td>{inv.index}.</td>
                  <td>{inv.tcNo}</td>
                  <td>{inv.invoiceDate}</td>
                  <td>{inv.invoiceType}</td>
                  <td>{inv.dueDate}</td>
                  <td><Link className={styles.idLink} to={appPath(`/internal-user/vc/ops-tc/hire-invoice?comid=${comId}&page=${page}&randomid=${ctx.randomId}&invoiceid=${inv.invoiceId}`)} reloadDocument>{inv.invoiceNo}</Link></td>
                  <td>{inv.hireDays.total}{inv.hireDays.ranges.map((r) => <div key={r}>{r}</div>)}</td>
                  <td className={negClass(inv.amount).trim()}>{fmt(inv.amount)}</td>
                  <td><Button size="sm" variant="outline" label="Generate PDF" onClick={() => downloadTcHireInvoicePdf(inv.invoiceId).catch((e) => fail(e.message))} /></td>
                  <td>{inv.canReceivePayment ? <Button size="sm" variant="primary" label={inv.paymentLabel} onClick={() => setPayFor(inv)} /> : null}</td>
                  <td><SavedAttachmentLinks items={inv.upload} /></td>
                  {ctx.auth.isMgmtUser ? (
                    <>
                      <td>{inv.canOpen ? <Button size="sm" variant="outline" label="Open" onClick={() => act(() => reopenTcHireInvoice(inv.invoiceId), 'Hire Invoice reopened.')} /> : null}</td>
                      <td>{inv.canDelete ? <RowDelButton title="Delete Entry" onClick={() => act(() => deleteTcHireInvoice(inv.invoiceId), 'Hire Invoice deleted successfully', 'Are you sure you want to delete this statement permanently?')} /> : null}</td>
                    </>
                  ) : null}
                  <td>
                    {inv.canCancel
                      ? <Button size="sm" variant="outline" label="Cancel" onClick={() => act(() => cancelTcHireInvoice(inv.invoiceId), 'Hire Invoice cancelled.', 'Are you sure you want to cancel this entry permanently?')} />
                      : <span style={{ color: '#d14343', fontWeight: 700 }}>Cancelled</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScrollCue>
      </Card>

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
