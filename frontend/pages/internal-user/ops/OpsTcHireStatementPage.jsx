import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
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
import { appPath } from '@bainbridge/shared-routing';
import { formatAmount, isNegativeAmount } from '../../../utils/amountFormat.js';
import {
  calcInputFromForm,
  computeTcHireTotals,
  deleteTcHireStatement,
  downloadTcHireProvisionalPdf,
  downloadTcHireStatementPdf,
  fetchTcHireStatementForm,
  num,
  receiveTcHireStatementPayment,
  reopenTcHireStatement,
  saveTcHireStatement,
} from '../../../services/tcHireStatement.js';
import { notifyRecentWorkUpdated } from '../../../services/recentWork.js';
import CountryMultiSelect from '../masters/port-cost-type/CountryMultiSelect.jsx';
import OpsVcBackHeaderActions from './OpsVcBackHeaderActions.jsx';
import SavedAttachmentLinks, { savedAttachments } from './SavedAttachmentLinks.jsx';
import VoyageOpsHeading from './VoyageOpsHeading.jsx';
import styles from './OpsVcHireStatementPage.module.css';
import tc from './OpsTcFinanceForms.module.css';
import { OvalToggle, PaymentStatusSwitch, RouteChips, useStickySummary } from './tcFinanceUi.jsx';

const SOC = { label: 'SOC', href: appPath('/internal-user/vc') };
const TC_OPS = { label: 'TC Ops', href: appPath('/internal-user/vc/ops-tc/in-ops-glance') };
const BASE_CRUMBS = [SOC, TC_OPS];

const blankLine = () => ({ orcId: '', description: '', amount: '', chkOwnerAcc: false });
const blankAdj = () => ({ orcId: '', fixtureNo: '', vessel: '', description: '', amount: '' });
const blankBunker = () => ({ bunkerId: '', qty: '', price: '' });
const blankOff = (rate = '') => ({ reason: '', offFrom: '', offTo: '', percent: '', days: '', hireRate: rate, bunkers: [blankBunker()] });

const opts = (rows, placeholder = 'Select') => [
  { value: '', label: placeholder },
  ...(rows || []).map((row) => ({ value: String(row.id), label: row.name })),
];
// Display-only amounts: same 2-decimal rounding as before, with thousands separators.
const money = formatAmount;
const nonEmpty = (rows, blank) => (rows && rows.length ? rows : [blank()]);
const negClass = (value) => (isNegativeAmount(value) ? ` ${tc.negative}` : '');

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

function Select({ value, options, onChange, disabled, label }) {
  return (
    <div className={styles.cardSelect}>
      <CardSelect value={value || ''} options={options} placeholder="Select" ariaLabel={label} align="start" disabled={disabled} onChange={onChange} />
    </div>
  );
}

/** Add/remove row list; render(row, update) draws the cells of one row. */
function RowList({ rows, setRows, blank, disabled, render, cols }) {
  const update = (index, patch) => setRows(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  return rows.map((row, index) => (
    <div key={index} className={`${styles.adjRow} ${cols}`}>
      {render(row, (patch) => update(index, patch), index)}
      <div className={styles.rowActions}>
        <RowDelButton title="Remove row" disabled={disabled} onClick={() => setRows(rows.length <= 1 ? [blank()] : rows.filter((_, i) => i !== index))} />
        {index === rows.length - 1 ? <RowAddButton title="Add row" disabled={disabled} onClick={() => setRows([...rows, blank()])} /> : null}
      </div>
    </div>
  ));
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
      onChange={(event) => onChange?.(event.target.value)}
    />
  );
}

// anyGrade: off-hire rows count and show their amount with or without a grade (Legacy invoice_hiretc.php:643-658).
function BunkerRows({ rows, setRows, grades, disabled, anyGrade = false }) {
  return (
    <div className={styles.checkPanel}>
      <div className={`${styles.adjHead} ${styles.colsBunker}`}>
        <span>Bunker Grade</span><span>Qty (MT)</span><span>Price (USD)</span><span>Amount (USD)</span><span />
      </div>
      <RowList
        rows={rows}
        setRows={setRows}
        blank={blankBunker}
        disabled={disabled}
        cols={styles.colsBunker}
        render={(row, up) => (
          <>
            <Select value={row.bunkerId} options={opts(grades)} disabled={disabled} label="Bunker grade" onChange={(v) => up({ bunkerId: v, ...(v ? {} : { qty: '', price: '' }) })} />
            <Input value={row.qty} disabled={disabled} onChange={(v) => up({ qty: v })} />
            <Input value={row.price} disabled={disabled} onChange={(v) => up({ price: v })} />
            <Input readOnly value={row.bunkerId || (anyGrade && (row.qty || row.price)) ? money(num(row.qty) * num(row.price)) : ''} />
          </>
        )}
      />
    </div>
  );
}

function LineRows({ title, rows, setRows, orc, disabled, adjustment, fixtures, vessels, fixtureVessel }) {
  return (
    <>
      <div className={styles.subhead}>{title}</div>
      <div className={`${styles.adjHead} ${adjustment ? styles.colsAdjustment : styles.colsOthless}`}>
        <span>Cost Type</span>{adjustment ? <><span>Fixture No</span><span>Vessel</span></> : null}<span>Description</span><span>Amount</span><span />
      </div>
      <RowList
        rows={rows}
        setRows={setRows}
        blank={adjustment ? blankAdj : blankLine}
        disabled={disabled}
        cols={adjustment ? styles.colsAdjustment : styles.colsOthless}
        render={(row, up) => (
          <>
            <Select value={row.orcId} options={opts(orc)} disabled={disabled} label={`${title} cost type`} onChange={(v) => up({ orcId: v })} />
            {adjustment ? (
              <>
                <Select value={row.fixtureNo} options={opts(fixtures)} disabled={disabled} label="Fixture" onChange={(v) => up({ fixtureNo: v, vessel: fixtureVessel.get(String(v)) || '' })} />
                <Select value={row.vessel} options={opts((vessels || []).filter((v) => String(v.id) === (fixtureVessel.get(String(row.fixtureNo)) || '-') || String(v.id) === String(row.vessel)))} disabled={disabled} label="Vessel" onChange={(v) => up({ vessel: v })} />
              </>
            ) : null}
            <textarea className={`${styles.textarea} ${styles.textareaSmall}`} rows={2} placeholder="Description..." value={row.description} disabled={disabled} onChange={(e) => up({ description: e.target.value })} />
            <Input value={row.amount} placeholder="0.00" disabled={disabled} onChange={(v) => up({ amount: v })} />
          </>
        )}
      />
    </>
  );
}

function PaymentModal({ invoice, onClose, onSubmit }) {
  const [amount, setAmount] = useState(String(invoice.pAmt || invoice.amount || ''));
  const [date, setDate] = useState(invoice.pDate || '');
  const [remarks, setRemarks] = useState('');
  const [files, setFiles] = useState([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const submit = async (event) => {
    event.preventDefault();
    if (!(num(amount) > 0) || !date) {
      setError('Payment amount and date are required.');
      return;
    }
    setSaving(true);
    try {
      await onSubmit({ amount, paymentDate: date, remarks }, files);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };
  return (
    <div className={styles.modalBackdrop}>
      <div className={styles.modal}>
        <h3>Payment Actioned - {invoice.invoiceNo}</h3>
        {error ? <div className={styles.error}>{error}</div> : null}
        <form onSubmit={submit}>
          <div className={styles.modalField}><label>Amount To Pay</label><input readOnly value={invoice.amount} /></div>
          <div className={styles.modalField}><label htmlFor="tcPayAmt">Amount Paid</label><input id="tcPayAmt" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
          <div className={styles.modalField}><label htmlFor="tcPayDate">Date</label><DmyDateInput id="tcPayDate" value={date} onChange={setDate} required /></div>
          <div className={styles.modalField}><label htmlFor="tcPayRem">Remarks</label><textarea id="tcPayRem" rows={3} value={remarks} onChange={(e) => setRemarks(e.target.value)} /></div>
          <div className={styles.modalField}><label htmlFor="tcPayFiles">Attachments</label><input id="tcPayFiles" type="file" multiple onChange={(e) => setFiles(Array.from(e.target.files || []))} /></div>
          <div className={styles.modalActions}>
            <Button type="button" variant="outline" label="Cancel" onClick={onClose} />
            <Button type="submit" variant="primary" label={saving ? 'Saving...' : 'Submit'} disabled={saving} />
          </div>
        </form>
      </div>
    </div>
  );
}

export default function OpsTcHireStatementPage() {
  const alert = useAlert();
  const confirm = useConfirm();
  const [searchParams] = useSearchParams();
  const comId = searchParams.get('comid') || searchParams.get('comId') || '';
  const randomId = searchParams.get('randomid') || searchParams.get('randomId') || '';
  const page = searchParams.get('page') || '1';
  const invoiceParam = searchParams.get('invoiceid') || '';

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [files, setFiles] = useState([]);
  const [payInvoice, setPayInvoice] = useState(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    fetchTcHireStatementForm({ comid: comId, randomid: randomId, page, invoiceid: invoiceParam })
      .then((res) => {
        if (cancelled) return;
        const f = res.form;
        setData(res);
        setForm({
          ...f,
          addRows: nonEmpty(f.addRows, blankLine),
          subRows: nonEmpty(f.subRows, blankLine),
          holdRows: nonEmpty(f.holdRows, blankLine),
          surveyRows: nonEmpty(f.surveyRows, blankLine),
          adjAddRows: nonEmpty(f.adjAddRows, blankAdj),
          adjSubRows: nonEmpty(f.adjSubRows, blankAdj),
          offhireRows: nonEmpty(f.offhireRows.map((r) => ({ ...r, bunkers: nonEmpty(r.bunkers, blankBunker) })), () => blankOff(res.hireRates[0])),
          bunkerDelRows: nonEmpty(f.bunkerDelRows, blankBunker),
          bunkerRedelRows: nonEmpty(f.bunkerRedelRows, blankBunker),
          bunkerOverRows: nonEmpty(f.bunkerOverRows, blankBunker),
        });
        setFiles([]);
      })
      .catch((err) => !cancelled && setError(err.message))
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [comId, randomId, page, invoiceParam, reload]);

  const set = useCallback((patch) => setForm((current) => ({ ...current, ...patch })), []);
  const calc = useMemo(() => (form ? computeTcHireTotals(calcInputFromForm(form)) : null), [form]);

  const backHref = appPath(`/internal-user/vc/ops-tc/payment-grid?comid=${encodeURIComponent(comId)}&page=${encodeURIComponent(page)}`);
  const worksheetHref = appPath(`/internal-user/vc/ops-tc/cost-sheet?comid=${encodeURIComponent(comId)}`);
  const fixtureVessel = useMemo(() => new Map((data?.fixtures || []).map((f) => [String(f.id), f.vesselId || ''])), [data]);
  const summary = useStickySummary(Boolean(form && data && calc));

  if (!form || !data || !calc) {
    return (
      <div className={`zafira-page ${styles.page} ${tc.root}`}>
        <VoyageOpsHeading title="Hire Statement" breadcrumbs={[...BASE_CRUMBS, { label: 'Contract Finance', href: backHref }]} />
        <OpsVcBackHeaderActions backHref={backHref} />
        {loading ? <LoadingOverlay show label="Loading hire statement..." /> : null}
        {error ? <div className={styles.error}>{error}</div> : null}
      </div>
    );
  }

  const auth = data.auth;
  const status = form.status;
  const hasDraft = status != null;
  const viewing = data.viewingSaved;
  const showCreator = !viewing && auth.creator && (!hasDraft || status === 0 || status === 2);
  const showApp1 = !viewing && auth.approver1 && (status === 1 || status === 4);
  const showApp2 = !viewing && auth.approver2 && status === 3;
  const editable = showCreator || showApp1 || showApp2;
  const dis = !editable || saving;
  const balanceNeg = calc.balance < 0;
  const bankOptions = balanceNeg ? opts(data.companyBankingDetails) : opts(data.vendorBanking);

  const submit = async (nextStatus) => {
    if (!form.shipOwner) return setError('Creating Company is required.');
    if (!form.invoiceType) return setError('Statement Type is required.');
    if (!form.invoiceNo || !form.invoiceDate) return setError('Hire Statement Number and Date are required.');
    if (!(num(form.exchangeRate) > 0) || !form.exchangeDate || !form.exchangeCurrency) return setError('Exchange Rate, Exchange Date and Exchange To Currency are required.');
    if (!form.paymentTerms) return setError('Payment Terms are required.');
    if (form.periods.some((p) => !p.hireTo)) return setError('Hire To is required for every period.');
    if (nextStatus === 1 && !(form.selApprovers || []).length) return setError('Please select all Level 1 Approvers first.');
    const incomplete = [...form.adjAddRows, ...form.adjSubRows].some((r) => (r.description || num(r.amount) || r.orcId || r.fixtureNo || r.vessel)
      && !(r.orcId && r.fixtureNo && r.vessel && r.description && num(r.amount)));
    if (incomplete) return setError('Please select all the fields in Adjustment.');
    if ([...form.addRows, ...form.subRows].some((r) => num(r.amount) > 0 && !r.orcId)) return setError('Please Select Cost Type.');
    const ok = await confirm({ title: 'Confirmation', message: 'Are you sure you want to save this data ?', confirmLabel: 'Yes' });
    if (!ok) return;
    setSaving(true);
    setError('');
    try {
      await saveTcHireStatement({
        ...form,
        comId: data.comId,
        randomId: data.randomId,
        page,
        status: nextStatus,
        invoiceId: form.invoiceId,
        recoveryKeys: form.recoveries.filter((r) => r.checked).map((r) => r.key),
        prevStatementKeys: form.prevStatements.filter((p) => p.checked).map((p) => p.key),
      }, files);
      notifyRecentWorkUpdated();
      await alert({ title: 'Saved', message: 'Hire Statement added/updated successfully', confirmLabel: 'OK' });
      setReload((n) => n + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const rowAction = async (kind, row) => {
    try {
      if (kind === 'pdf') return await downloadTcHireStatementPdf(row.invoiceId);
      if (kind === 'payment') return setPayInvoice(row);
      const ok = await confirm({
        title: 'Confirmation',
        message: kind === 'delete' ? 'Are you sure you want to delete this hire statement permanently?' : 'Are you sure you want to open this hire statement for editing?',
        confirmLabel: 'Yes',
      });
      if (!ok) return null;
      if (kind === 'delete') await deleteTcHireStatement(row.invoiceId);
      else await reopenTcHireStatement(row.invoiceId);
      notifyRecentWorkUpdated();
      setReload((n) => n + 1);
      return null;
    } catch (err) {
      setError(err.message);
      return null;
    }
  };

  const approveApp1 = auth.hasApp2 ? 3 : 5;
  const reviewApp2 = auth.hasApp1 ? 4 : 2;
  const cur = 'USD';
  const lastUpdated = [data.lastUpdatedBy, data.lastUpdatedAt].filter(Boolean).join(' - ');

  return (
    <div className={`zafira-page ${styles.page} ${tc.root}`}>
      <VoyageOpsHeading
        title={viewing ? `Hire Statement ${form.invoiceNo}` : 'Hire Statement Creation'}
        voyageNo={data.tcNo}
        vesselName={`${data.vesselName}${data.vendorName ? ` · ${data.vendorName}` : ''}`}
        worksheetHref={worksheetHref}
        breadcrumbs={[...BASE_CRUMBS, { label: 'Contract Finance', href: backHref }]}
      />
      <OpsVcBackHeaderActions backHref={backHref} disabled={saving} />
      {loading || saving ? <LoadingOverlay show label={saving ? 'Saving hire statement...' : 'Loading hire statement...'} /> : null}
      {error ? <div className={styles.error}>{error}</div> : null}

      <div className={styles.pageHead}>
        <div className={styles.pageSub}>
          {data.cpDate ? <span>CP <b>{data.cpDate}</b></span> : null}
          <RouteChips cls={styles} ports={[data.deliveryPort, data.redeliveryPort]} />
          {viewing ? <span>Saved statement (read-only)</span> : null}
          {lastUpdated ? <span>(LAST UPDATED BY/TIME) <b>{lastUpdated}</b></span> : null}
        </div>
        <div className={styles.histActions}>
          {data.hasApproved ? <Button variant="outline" label="Generate Provisional Statement" onClick={() => downloadTcHireProvisionalPdf(data.comId, data.randomId).catch((e) => setError(e.message))} /> : null}
          {form.invoiceId ? <Button variant="outline" label="Generate PDF" onClick={() => downloadTcHireStatementPdf(form.invoiceId).catch((e) => setError(e.message))} /> : null}
          {viewing ? <Button variant="primary" label="Back to statement" href={appPath(`/internal-user/vc/ops-tc/hire-statement?comid=${comId}&page=${page}&randomid=${data.randomId}`)} /> : null}
        </div>
      </div>

      {data.accrualLocked && !viewing ? (
        <div className={styles.infoBox}>An approved Accrual statement exists; the creation form is hidden.</div>
      ) : (
      <>
      <Card num="1" title="Statement Details">
        <div className={styles.sdGrid}>
          <div className={styles.sdLeft}>
            <div className={styles.stripCard}>
              <div className={styles.stripLabel}>Creating Company <span className={styles.req}>*</span></div>
              <div className={styles.stripControl}><Select value={form.shipOwner} options={opts(data.owners)} disabled={dis} label="Creating Company" onChange={(v) => set({ shipOwner: v })} /></div>
            </div>
            <div className={`${styles.stripCard} ${styles.bankStrip}`}>
              <div className={styles.stripLabel}>Banking Details</div>
              <div className={styles.stripControl}>
                {!balanceNeg && !data.vendorBanking.length ? (
                  // Legacy invoice_hiretc.php:1589-1594: no owner bank -> "Create Banking Details" to the vendor record.
                  <Button
                    variant="outline"
                    icon="plus"
                    label="Create Banking Details"
                    title="Opens this owner's vendor record in a new tab"
                    href={appPath(data.vendorInternalId
                      ? `/internal-user/vc/masters/vendor?${new URLSearchParams({ edit: data.vendorInternalId, from: 'payment' })}`
                      : '/internal-user/vc/masters/vendor')}
                    target="_blank"
                    rel="noopener"
                  />
                ) : (
                  <Select
                    value={balanceNeg ? form.bankingDetailId : form.bankingId}
                    options={bankOptions}
                    disabled={dis}
                    label="Banking Details"
                    onChange={(v) => set(balanceNeg ? { bankingDetailId: v } : { bankingId: v })}
                  />
                )}
              </div>
            </div>
          </div>
          <div className={styles.sdRight}>
            <div className={styles.infoBox}>
              <div className={styles.ibTitle}>To</div>
              <div className={styles.ibName}>{data.vendorName || '-'}</div>
              <div className={styles.ibSub}>{data.vendorAddress || '-'}</div>
            </div>
            <div className={styles.stripCard} style={{ alignItems: 'flex-start' }}>
              <div style={{ width: '100%' }}>
                <div className={styles.stripLabel}>Hire Details</div>
                <div className={styles.hdGrid}>
                  {[['TC No.', data.tcNo], ['Vessel', data.vesselName], ['CP Date', data.cpDate], ['Contract Ref.', data.cpNumber], ['DEL', data.deliveryPort], ['RE DEL', data.redeliveryPort]].map(([label, value]) => (
                    <div key={label} className={styles.hdRow}><span className={styles.hdLabel}>{label}</span><span className={styles.hdVal}>{value || '-'}</span></div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </Card>

      <Card num="2" title="Statement & Hire Details">
        <div className={styles.s2Fields}>
        <div className={styles.grid2}>
          <Field id="invType" label="Statement Type *" className={styles.field}><Select value={form.invoiceType} options={opts(data.invoiceTypes)} disabled={dis} label="Statement Type" onChange={(v) => set({ invoiceType: v, ...(v === 'PFHS' ? { invoiceNo: `${data.tcNo}PFHS` } : {}) })} /></Field>
          <Field id="invNo" label="Hire Statement Number *" className={styles.field}><Input readOnly value={form.invoiceNo} /></Field>
          <Field id="invDate" label="Hire Statement Date *" className={styles.field}><DmyDateInput id="invDate" value={form.invoiceDate} disabled={dis} onChange={(v) => set({ invoiceDate: v })} /></Field>
          <Field id="xr" label="Exchange Rate *" className={styles.field}><Input value={form.exchangeRate} disabled={dis} onChange={(v) => set({ exchangeRate: v })} /></Field>
          <Field id="xd" label="Exchange Date *" className={styles.field}><DmyDateInput id="xd" value={form.exchangeDate} disabled={dis} onChange={(v) => set({ exchangeDate: v })} /></Field>
          <Field id="xc" label="Exchange To Currency *" className={styles.field}><Select value={form.exchangeCurrency} options={opts(data.currencies)} disabled={dis} label="Currency" onChange={(v) => set({ exchangeCurrency: v })} /></Field>
          <Field id="del" label="Delivery Date/Time" className={styles.field}><Input readOnly value={data.deliveryDate} /></Field>
          <Field id="redel" label="Re-Delivery Date/Time" className={styles.field}><Input readOnly value={data.redeliveryDate} /></Field>
          <Field id="pt" label="Payment Terms *" className={styles.field}><Input value={form.paymentTerms} disabled={dis} onChange={(v) => set({ paymentTerms: v })} /></Field>
        </div>
        <Field id="desc" label="Description" className={styles.field}>
          <textarea className={`${styles.textarea} ${styles.textareaSmall}`} rows={3} value={form.description || ''} disabled={dis} onChange={(e) => set({ description: e.target.value })} />
        </Field>
        </div>
      </Card>

      <Card num="3" title="Hire Calculations">
        <div className={styles.s3StatsRow}>
          <Field id="tcdays" label="TC Days" className={styles.field}><Input readOnly value={data.estHireDays} /></Field>
        </div>
        <TableScrollCue className={styles.tableWrap}>
          <table className={`${styles.hireDaysTable} ${tc.hireDaysTable}`}>
            <thead>
              <tr><th>TTL Days</th><th>Bal Days</th><th>Hire ({cur}/Day)</th><th>Hire From</th><th>Hire To *</th><th>Hire Day</th><th>Hire ({cur})</th></tr>
            </thead>
            <tbody>
              {form.periods.map((p, i) => (
                <tr key={p.randomId}>
                  <td><Input readOnly value={p.totalDays} /></td>
                  <td><Input readOnly value={Number(p.totalDays).toFixed(5)} /></td>
                  <td><Input readOnly value={p.dailyRate} /></td>
                  <td className={styles.dateCell}><DmyDateInput id={`hf${i}`} enableTime className={styles.input} value={p.hireFrom} disabled /></td>
                  <td className={styles.dateCell}>
                    <DmyDateInput id={`ht${i}`} enableTime className={styles.input} value={p.hireTo} disabled={dis}
                      onChange={(v) => set({ periods: form.periods.map((x, j) => (j === i ? { ...x, hireTo: v } : x)) })} />
                  </td>
                  <td><Input readOnly value={calc.periodRows[i].utilisedDays.toFixed(5)} /></td>
                  <td><Input readOnly value={money(calc.periodRows[i].hireExBallast)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableScrollCue>
        <div className={styles.inlineHeadRow}>
          <OvalToggle cls={styles} on={Boolean(form.chkBallast)} disabled={dis} label={`Ballast Bonus (${cur})`} onToggle={() => set({ chkBallast: !form.chkBallast })}>
            {form.chkBallast ? <Input readOnly value={money(calc.ballastTotal)} /> : null}
          </OvalToggle>
        </div>
        <div className={styles.totalStrip}><span className={styles.tsl}>Hire + Ballast Bonus</span><span className={`${styles.tsv}${negClass(calc.totalHire)}`}>{cur} {money(calc.totalHire)}</span></div>
      </Card>

      <Card num="4" title="Adjustments">
        <LineRows title="Add Adjustment" rows={form.adjAddRows} setRows={(rows) => set({ adjAddRows: rows })} orc={data.orcOptions} disabled={dis} adjustment fixtures={data.fixtures} vessels={data.vessels} fixtureVessel={fixtureVessel} />
        <div className={styles.subhead}>Other Add</div>
        <Field id="cve" label={`CVE (${cur})`} className={styles.field}><Input readOnly value={money(calc.cveTotal)} /></Field>
        <LineRows title="Other Add Rows" rows={form.addRows} setRows={(rows) => set({ addRows: rows })} orc={data.orcOptions} disabled={dis} />
        <LineRows title="Less Adjustment" rows={form.adjSubRows} setRows={(rows) => set({ adjSubRows: rows })} orc={data.orcOptions} disabled={dis} adjustment fixtures={data.fixtures} vessels={data.vessels} fixtureVessel={fixtureVessel} />
        <div className={styles.subhead}>Other Less</div>
        <div className={styles.grid2}>
          <Field id="ac" label="Address Commission (%)" className={styles.field}><Input readOnly value={money(calc.addCommTotal)} /></Field>
          <Field id="bc" label="Broker Commission (%)" className={styles.field}><Input readOnly value={money(calc.broCommTotal)} /></Field>
        </div>
        <LineRows title="Other Less Rows" rows={form.subRows} setRows={(rows) => set({ subRows: rows })} orc={data.orcOptions} disabled={dis} />
      </Card>

      <Card num="5" title="Off-Hire, Bunkers, Hold Cleaning and Surveys">
        <label className={styles.checkItem}>
          <input type="checkbox" checked={Boolean(form.chkOffhire)} disabled={dis} onChange={(e) => set({ chkOffhire: e.target.checked })} />
          <span>Off-hire ({cur})</span>
        </label>
        {form.chkOffhire ? (
          <div className={styles.checkPanel}>
            {calc.offhireRows.map((calcRow, k) => {
              const row = form.offhireRows[k];
              const up = (patch) => set({ offhireRows: form.offhireRows.map((r, i) => (i === k ? { ...r, ...patch } : r)) });
              const dated = row.offFrom && row.offTo;
              return (
                <div key={k} style={{ borderBottom: '1px solid #e5eaee', paddingBottom: 8, marginBottom: 8 }}>
                  <div className={styles.offhireHead}><span>Reason</span><span>From</span><span>To</span><span>%</span><span>Days</span><span>Hire/Day</span><span>Amount</span><span /></div>
                  <div className={styles.offhireRow}>
                    <textarea className={`${styles.textarea} ${styles.textareaSmall}`} placeholder="Off Hire Reason..." value={row.reason} disabled={dis} onChange={(e) => up({ reason: e.target.value })} />
                    <div className={styles.dateCell}><DmyDateInput id={`of${k}`} enableTime className={styles.input} value={row.offFrom} disabled={dis} onChange={(v) => up({ offFrom: v })} /></div>
                    <div className={styles.dateCell}><DmyDateInput id={`ot${k}`} enableTime className={styles.input} value={row.offTo} disabled={dis} onChange={(v) => up({ offTo: v })} /></div>
                    <Input value={row.percent} disabled={dis} placeholder="%" onChange={(v) => up({ percent: v })} />
                    <Input value={dated ? calcRow.days.toFixed(5) : row.days} readOnly={Boolean(dated)} disabled={dis} onChange={(v) => up({ days: v })} />
                    <div className={styles.cardSelect}>
                      <CardSelect value={String(row.hireRate ?? '')} options={data.hireRates.map((r) => ({ value: String(r), label: String(r) }))} placeholder="Select" ariaLabel="Off-hire rate" align="start" disabled={dis} onChange={(v) => up({ hireRate: v })} />
                    </div>
                    <Input readOnly value={money(calcRow.amount)} />
                    <div className={styles.rowActions}>
                      <RowDelButton title="Remove off-hire" disabled={dis} onClick={() => set({ offhireRows: form.offhireRows.length <= 1 ? [blankOff(data.hireRates[0])] : form.offhireRows.filter((_, i) => i !== k) })} />
                      {k === form.offhireRows.length - 1 ? <RowAddButton title="Add Off-Hire" disabled={dis} onClick={() => set({ offhireRows: [...form.offhireRows, blankOff(data.hireRates[0])] })} /> : null}
                    </div>
                  </div>
                  <BunkerRows anyGrade rows={row.bunkers} setRows={(rows) => up({ bunkers: rows })} grades={data.bunkerGrades} disabled={dis} />
                </div>
              );
            })}
          </div>
        ) : null}

        <label className={styles.checkItem}>
          <input type="checkbox" checked={Boolean(form.chkDelivery)} disabled={dis} onChange={(e) => set({ chkDelivery: e.target.checked })} />
          <span>Delivery Bunkers</span>
        </label>
        {form.chkDelivery ? <BunkerRows rows={form.bunkerDelRows} setRows={(rows) => set({ bunkerDelRows: rows })} grades={data.bunkerGrades} disabled={dis} /> : null}
        <label className={styles.checkItem}>
          <input type="checkbox" checked={Boolean(form.chkRedelivery)} disabled={dis} onChange={(e) => set({ chkRedelivery: e.target.checked })} />
          <span>Re-Delivery Bunkers</span>
        </label>
        {form.chkRedelivery ? <BunkerRows rows={form.bunkerRedelRows} setRows={(rows) => set({ bunkerRedelRows: rows })} grades={data.bunkerGrades} disabled={dis} /> : null}
        <label className={styles.checkItem}>
          <input type="checkbox" checked={Boolean(form.chkOverconsp)} disabled={dis} onChange={(e) => set({ chkOverconsp: e.target.checked })} />
          <span>Bunker Over Consumption as per Weather Routing</span>
        </label>
        {form.chkOverconsp ? <BunkerRows rows={form.bunkerOverRows} setRows={(rows) => set({ bunkerOverRows: rows })} grades={data.bunkerGrades} disabled={dis} /> : null}

        <div className={styles.subhead}>Hold Cleaning</div>
        <div className={`${styles.adjHead} ${tc.colsHold}`}><span>Description</span><span>Amount</span><span /></div>
        <RowList rows={form.holdRows} setRows={(rows) => set({ holdRows: rows })} blank={blankLine} disabled={dis} cols={tc.colsHold}
          render={(row, up) => (<><textarea className={`${styles.textarea} ${styles.textareaSmall}`} rows={1} placeholder="Description..." value={row.description} disabled={dis} onChange={(e) => up({ description: e.target.value })} /><Input value={row.amount} placeholder="0.00" disabled={dis} onChange={(v) => up({ amount: v })} /></>)} />
        <div className={styles.subhead}>On/Off hire survey</div>
        <div className={`${styles.adjHead} ${tc.colsSurvey}`}><span>Description</span><span>Owner&apos;s Account</span><span>Amount</span><span /></div>
        <RowList rows={form.surveyRows} setRows={(rows) => set({ surveyRows: rows })} blank={blankLine} disabled={dis} cols={tc.colsSurvey}
          render={(row, up) => (
            <>
              <textarea className={`${styles.textarea} ${styles.textareaSmall}`} rows={1} placeholder="Description..." value={row.description} disabled={dis} onChange={(e) => up({ description: e.target.value })} />
              <label className={styles.ownerChk}><input type="checkbox" checked={Boolean(row.chkOwnerAcc)} disabled={dis} onChange={(e) => up({ chkOwnerAcc: e.target.checked })} /> On Owner&apos;s Account</label>
              <Input value={row.amount} placeholder="0.00" disabled={dis} onChange={(v) => up({ amount: v })} />
            </>
          )} />
        {form.recoveries.length || form.prevStatements.length ? <div className={styles.subhead}>Recoveries and Previous Statements</div> : null}
        {form.recoveries.length ? form.recoveries.map((r, i) => (
          <label key={r.key} className={styles.checkItem}>
            <input type="checkbox" checked={Boolean(r.checked)} disabled={dis} onChange={(e) => set({ recoveries: form.recoveries.map((x, j) => (j === i ? { ...x, checked: e.target.checked } : x)) })} />
            <span>{i + 1}. {r.description}</span><b style={{ marginLeft: 'auto' }}>{money(r.amount)}</b>
          </label>
        )) : null}
        {form.prevStatements.length ? form.prevStatements.map((p, i) => (
          <label key={p.key} className={styles.checkItem}>
            <input type="checkbox" checked={Boolean(p.checked)} disabled={dis} onChange={(e) => set({ prevStatements: form.prevStatements.map((x, j) => (j === i ? { ...x, checked: e.target.checked } : x)) })} />
            <span>{p.invoiceNo}({p.invoiceDate}){p.identify === 'VC' ? ' - Spot' : ''}</span><b style={{ marginLeft: 'auto' }}>{money(p.pAmt)}</b>
          </label>
        )) : null}
      </Card>

      {/* Spot pattern: the title scrolls with the page; the tiles dock to the bottom of the screen until their section is reached. */}
      <div ref={summary.headRef} className={styles.payableSummaryInPlaceHead}>
        <span className={styles.cardNum}>6</span>
        <div className={styles.cardTitle}>Payables Summary</div>
      </div>
      <section ref={summary.cardRef} className={[styles.card, styles.stickyPayableSummary, tc.noDockPhone, summary.stuck ? styles.stickyPayableSummaryStuck : ''].filter(Boolean).join(' ')}>
        <div className={`${styles.cardBody} ${styles.stickyPayableBody}`}>
          <div className={`${styles.summaryTiles} ${calc.hasPrevAdj ? tc.tiles4 : ''}`}>
            <div className={`${styles.tile} ${styles.tileNavy}`}><div className={styles.tlLabel}>Total Hire for this Inv ({cur})</div><div className={`${styles.tlVal}${isNegativeAmount(calc.finalAmt) ? ` ${tc.negOnDark}` : ''}`}>{money(calc.finalAmt)}</div></div>
            <div className={`${styles.tile} ${styles.tilePeach}`}><div className={styles.tlLabel}>Balance ({cur})</div><div className={`${styles.tlVal}${negClass(calc.balance)}`}>{money(calc.balance)}</div></div>
            {calc.hasPrevAdj ? (
              <>
                <div className={`${styles.tile} ${tc.tileGrey}`}><div className={styles.tlLabel}>Previous Adjustment</div><div className={`${styles.tlVal}${negClass(calc.previousAdjustment)}`}>{money(calc.previousAdjustment)}</div></div>
                <div className={`${styles.tile} ${tc.tileGrey}`}><div className={styles.tlLabel}>Amount Payable (After Previous Adjustment)</div><div className={`${styles.tlVal}${negClass(calc.payableAfterPrevAdj)}`}>{money(calc.payableAfterPrevAdj)}</div></div>
              </>
            ) : null}
          </div>
        </div>
      </section>

      <Card num="7" title="Documents & Approvals">
        <div className={styles.docsApprovalGrid}>
          <div className={styles.docsApprovalLeft}>
            <div className={styles.docLabel}>Documents</div>
            <AttachmentDropzone
              files={files}
              existing={savedAttachments(form.upload, form.uploadName)}
              readOnly={dis}
              onAddFiles={(added) => setFiles((current) => [...current, ...added])}
              onRemoveFile={(index) => setFiles((current) => current.filter((_, i) => i !== index))}
            />
          </div>
          <div className={styles.docsApprovalRight}>
          {auth.approver2 ? (
            <div>
              <div className={styles.frLabel}>Payment Status</div>
              <PaymentStatusSwitch value={form.paymentStatus} disabled={dis} payableTitle="Payment Payable" holdTitle="Payment Hold" onChange={(v) => set({ paymentStatus: v })} />
            </div>
          ) : null}
          <div className={`${styles.field} ${styles.approverField}`}>
            <label className={styles.fieldLabel}>Level 1 Approver</label>
            <CountryMultiSelect options={data.approvers || []} value={form.selApprovers || []} onChange={(v) => set({ selApprovers: v })} placeholder="Choose Approver..." searchPlaceholder="Search approver..." />
          </div>
          <div className={styles.footerActions}>
            {showCreator ? (
              <>
                <Button variant="outline" label="Submit to edit" onClick={() => submit(0)} disabled={saving} />
                <Button variant="accent" label="Send for Approval" icon="send" onClick={() => submit(auth.sendForApprovalStatus)} disabled={saving} />
              </>
            ) : null}
            {showApp1 ? (
              <>
                <Button variant="primary" label="Send for Review" icon="send" onClick={() => submit(2)} disabled={saving} />
                <Button variant="accent" label="Submit & Approve" icon="send" onClick={() => submit(approveApp1)} disabled={saving} />
              </>
            ) : null}
            {showApp2 ? (
              <>
                <Button variant="primary" label="Send for Review" icon="send" onClick={() => submit(reviewApp2)} disabled={saving} />
                <Button variant="accent" label="Submit & Approve" icon="send" onClick={() => submit(5)} disabled={saving} />
              </>
            ) : null}
          </div>
          </div>
        </div>
      </Card>
      </>
      )}

      <Card num="8" title="Saved Hire Statements" className={styles.historyBody}>
        <TableScrollCue className={styles.tableWrap}>
          <table className={styles.historyTable}>
            <thead>
              <tr><th>#</th><th>TC No.</th><th>Statement Date</th><th>Statement Type</th><th>Hire Statement No.</th><th>Hire Days / Hire From - To</th><th>Amount</th><th>PDF</th><th>Attachment</th><th>Payment Actioned</th><th>Open</th><th>Delete</th><th>Last Updated</th></tr>
            </thead>
            <tbody>
              {data.existingInvoices.length ? data.existingInvoices.map((row, index) => (
                <tr key={row.invoiceId}>
                  <td>{index + 1}.</td>
                  <td>{row.tcNo}</td>
                  <td>{row.invoiceDate}</td>
                  <td>{row.invoiceTypeLabel}</td>
                  <td><a href={appPath(`/internal-user/vc/ops-tc/hire-statement?comid=${comId}&page=${page}&randomid=${data.randomId}&invoiceid=${row.invoiceId}`)}>{row.invoiceNo}</a></td>
                  <td>{row.hireDays}{row.periodLines.map((l) => <div key={l}>{l}</div>)}</td>
                  <td className={negClass(row.amount).trim()}>{money(row.amount)}</td>
                  <td><Button size="sm" variant="outline" label="PDF" onClick={() => rowAction('pdf', row)} /></td>
                  <td><SavedAttachmentLinks items={savedAttachments(row.upload, row.uploadName)} /></td>
                  <td>{row.canPayment ? <Button size="sm" variant="primary" label={row.pAmt > 0 ? `Paid ${money(row.pAmt)}` : 'Payment Actioned'} onClick={() => rowAction('payment', row)} /> : '-'}</td>
                  <td>{row.canOpen ? <Button size="sm" variant="outline" label="Open" onClick={() => rowAction('reopen', row)} /> : '-'}</td>
                  <td><RowDelButton title="Delete" onClick={() => rowAction('delete', row)} /></td>
                  <td>{[row.lastUpdatedBy, row.lastUpdatedAt].filter(Boolean).join(' - ') || '-'}</td>
                </tr>
              )) : (
                <tr><td colSpan={13} className={styles.historyEmpty}>Sorry , currently zero(0) records added.</td></tr>
              )}
            </tbody>
          </table>
        </TableScrollCue>
      </Card>

      {payInvoice ? (
        <PaymentModal
          invoice={payInvoice}
          onClose={() => setPayInvoice(null)}
          onSubmit={async (payload, payFiles) => {
            if (!auth.canPay) throw new Error('Only management users or users with payment access can record payments.');
            await receiveTcHireStatementPayment(payInvoice.invoiceId, payload, payFiles);
            setPayInvoice(null);
            await alert({ title: 'Saved', message: 'Hire Statement added/updated successfully', confirmLabel: 'OK' });
            setReload((n) => n + 1);
          }}
        />
      ) : null}
    </div>
  );
}
