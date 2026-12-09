import React from 'react';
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
} from '@bainbridge/shared-ui';
import { appPath } from '@bainbridge/shared-routing';
import { formatAmount, isNegativeAmount } from '../../../utils/amountFormat.js';
import CountryMultiSelect from '../masters/port-cost-type/CountryMultiSelect.jsx';
import { savedAttachments } from './SavedAttachmentLinks.jsx';
import VoyageOpsHeading from './VoyageOpsHeading.jsx';
import { RouteChips, TaxApplySwitch, useStickySummary } from './tcFinanceUi.jsx';
import fi from './OpsVcFreightInvoicePage.module.css';
import rpc from './OpsVcRequestPortCostPage.module.css';
import tc from './OpsTcFinanceForms.module.css';

/**
 * TC Other Invoice screen. OpsVcOtherInvoicePage keeps the data, calculations and saving for
 * both families; with profile "tc" it hands its state here. This view lays the TC form out with
 * the Spot Freight Invoice / Request Port Cost pieces (numbered cards, info cards, ADD / LESS
 * rows, GST / VAT switch, payable tiles). The Spot Other Invoice keeps its own screen.
 */

const negClass = (value) => (isNegativeAmount(value) ? tc.negative : '');
const amount = (value) => formatAmount(Number(value) || 0);

function Card({ num, title, children, cardRef, className = '' }) {
  return (
    <section ref={cardRef} className={[fi.card, className].filter(Boolean).join(' ')}>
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

function Req({ children }) {
  return <>{children} <span className={fi.req}>*</span></>;
}

function FormSelect({ id, label, value, options, onChange }) {
  return (
    <Field id={id} label={label} className={fi.field}>
      <div className={fi.cardSelect} data-field={id}>
        <CardSelect
          id={id}
          value={value || ''}
          options={options}
          placeholder="Select"
          ariaLabel={typeof label === 'string' ? label : id}
          align="start"
          onChange={onChange}
        />
      </div>
    </Field>
  );
}

function TextField({ id, label, value, onChange, readOnly = false }) {
  return (
    <Field id={id} label={label} className={fi.field}>
      <input
        id={id}
        className={`${fi.input} ${readOnly ? negClass(value) : ''}`}
        value={value ?? ''}
        readOnly={readOnly}
        onChange={readOnly ? undefined : (event) => onChange(event.target.value)}
      />
    </Field>
  );
}

function DateField({ id, label, value, onChange }) {
  return (
    <Field id={id} label={label} className={fi.field}>
      <DmyDateInput id={id} value={value || ''} onChange={onChange} />
    </Field>
  );
}

/**
 * Row dropdown. Option ids are made unique (index + value) because cost-type codes can repeat;
 * like the browser select it replaced, the first option with the saved value is shown.
 */
function RowSelect({ value, options, onChange, label }) {
  const list = [{ id: '', name: 'Select' }, ...options.map((o, i) => ({ id: `${i}|${o.value}`, name: o.label }))];
  const hit = options.findIndex((o) => String(o.value) === String(value ?? ''));
  let selected = '';
  if (value !== '' && value != null) selected = hit >= 0 ? list[hit + 1].id : String(value);
  const pick = (id) => {
    const m = /^(\d+)\|/.exec(id || '');
    onChange(m ? String(options[Number(m[1])].value) : (id || ''));
  };
  return (
    <div className={`${fi.cardSelect} ${rpc.adjSelect}`}>
      <CardSelect value={selected} options={list} placeholder="Select" ariaLabel={label} align="start" onChange={pick} />
    </div>
  );
}

/** Spot Request Port Cost adjustment rows: ADD / LESS tag, column heads, one grid row per line. */
function LineSection({ tag, title, rows, costOptions, fixtureOptions, vesselOptionsFor, adjustment = false, onAdd, onRemove, onUpdate }) {
  const rowClass = `${rpc.adjRow} ${adjustment ? rpc.adjRowFull : rpc.adjRowSimple} ${tc.lineRow}`;
  return (
    <div className={`${rpc.adjSection} ${tc.lineSection}`}>
      <div className={rpc.adjHead}>
        <span className={`${rpc.tag} ${tag === 'less' ? rpc.tagLess : rpc.tagAdd}`}>{tag === 'less' ? 'Less' : 'Add'}</span>
        <span className={rpc.adjSublabelText}>{title}</span>
      </div>
      <div className={`${rowClass} ${rpc.adjColHead}`} aria-hidden>
        <span>Cost Type</span>
        {adjustment ? <><span>Fixture No</span><span>Vessel</span></> : null}
        <span>Description</span>
        <span>Amount</span>
        <span />
      </div>
      {rows.map((row) => (
        <div key={row.id} className={rowClass}>
          <RowSelect label={`${title} cost type`} value={row.costType} options={costOptions} onChange={(value) => onUpdate(row.id, { costType: value })} />
          {adjustment ? (
            <>
              <RowSelect
                label={`${title} fixture no`}
                value={row.fixtureNo}
                options={fixtureOptions}
                onChange={(value) => onUpdate(row.id, {
                  fixtureNo: value,
                  vessel: fixtureOptions.find((o) => o.value === value)?.vesselId || '',
                })}
              />
              <RowSelect label={`${title} vessel`} value={row.vessel} options={vesselOptionsFor(row)} onChange={(value) => onUpdate(row.id, { vessel: value })} />
            </>
          ) : null}
          <textarea
            className={`${fi.input} ${tc.rowText}`}
            rows={1}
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
      <div className={rpc.adjAddRow}>
        <RowAddButton title="Add row" aria-label={`Add ${title} row`} onClick={onAdd} />
      </div>
    </div>
  );
}

/** Bank rows (Legacy otherinvoicetc.php:1400-1419: correspondent rows always shown, no IFSC). */
function BankingPanel({ detail }) {
  if (!detail) return null;
  return (
    <div className={rpc.bankPanel}>
      <table>
        <tbody>
          <tr><td>Address</td><td>{detail.address || '—'}</td></tr>
          <tr><td>Beneficiary A/C No.</td><td>{detail.accountNo || '—'}</td></tr>
          <tr><td>Beneficiary Bank</td><td>{detail.bank || detail.name || '—'}</td></tr>
          <tr><td>Beneficiary Bank Address</td><td>{detail.bankAddress || '—'}</td></tr>
          <tr><td>Beneficiary Bank Swift Code</td><td>{detail.swiftCode || '—'}</td></tr>
          <tr><td>IBAN No.</td><td>{detail.ibanNo || '—'}</td></tr>
          <tr><td>FED ABA</td><td>{detail.fedAba || '—'}</td></tr>
          <tr><td colSpan={2} className={tc.bankHead}>CORRESPONDENT DETAILS</td></tr>
          <tr><td>Correspondent Bank Name</td><td>{detail.correspondentBankName || '—'}</td></tr>
          <tr><td>Correspondent Bank Address</td><td>{detail.correspondentBankAddress || '—'}</td></tr>
          <tr><td>Account Number</td><td>{detail.correspondentAccountNo || '—'}</td></tr>
          <tr><td>Swift Code</td><td>{detail.correspondentSwiftCode || '—'}</td></tr>
        </tbody>
      </table>
    </div>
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
};

export default function OpsTcOtherInvoiceView({ vm }) {
  const {
    context, form, loading, saving, error, backHref, invoiceId, pageTitle, hasDraft, status,
    updateField, updateGst, sgstCgstLocked, igstLocked, taxEnabled, gstMode, totals, netLabel,
    amountLabel, currencyLabel, ownerOptions, invTypeOptions, currencyOptions, bankingOptions,
    bankingDetail, costOptions, fixtureOptions, vesselOptionsFor, attachFiles, setAttachFiles,
    existingUpload, existingUploadName, lines, existingInvoices, actions, onInvoiceAction,
    onGeneratePdf, paymentModal, loadFailed,
  } = vm;
  const summary = useStickySummary(Boolean(!loading && context));
  const busy = loading || saving || !context;

  return (
    <div className={`zafira-page ${fi.page} ${tc.root}`}>
      {context ? (
        <VoyageOpsHeading
          title="Other Invoice"
          voyageNo={context.tcNo}
          vesselName={[context.vesselName, context.vendorName].filter(Boolean).join(' · ')}
          worksheetHref={appPath(`/internal-user/vc/ops-tc/cost-sheet?comid=${encodeURIComponent(context.comId)}`)}
          breadcrumbs={[
            { label: 'SOC', href: appPath('/internal-user/vc') },
            { label: 'TC Ops', href: appPath('/internal-user/vc/ops-tc/in-ops-glance') },
            { label: 'Contract Finance', href: backHref },
          ]}
          currentPage="Other Invoice"
        />
      ) : null}
      {(loading || saving) ? <LoadingOverlay show label={saving ? 'Saving invoice…' : 'Loading invoice…'} /> : null}

      <div className={fi.toolbar}>
        <Button variant="outline" label="Back" href={backHref} disabled={saving} />
        {invoiceId ? <Button variant="outline" label="Generate PDF" onClick={onGeneratePdf} disabled={loading || saving} /> : null}
        {actions.map((action, index) => (
          <Button key={`${action.label}-${index}`} variant={action.variant} label={action.label} onClick={action.onClick} disabled={busy} />
        ))}
      </div>

      {context ? (
        <div className={fi.pageHead}>
          <div className={fi.pageSub}>
            <span><b>{pageTitle}</b>{hasDraft ? ` (Status ${status})` : ''}</span>
            {context.cpDate ? <span>CP <b>{context.cpDate}</b></span> : null}
            <RouteChips cls={fi} ports={[context.delivery, context.redelivery]} />
          </div>
        </div>
      ) : null}

      {error ? <div className={fi.error}>{error}</div> : null}

      {!loading && context ? (
        <>
          <div className={`${rpc.infoCards} ${tc.infoCards2}`}>
            <div className={rpc.infoCard}>
              <div className={rpc.icHead}>{ICONS.doc}<span>To</span></div>
              <div className={tc.toName}>{context.vendorName || '—'}</div>
              {(context.vendorAddressLines || []).map((line) => <div key={line} className={tc.toLine}>{line}</div>)}
            </div>
            <div className={rpc.infoCard}>
              <div className={rpc.icHead}>{ICONS.route}<span>Hire Details</span></div>
              {[['TC No', context.tcNo], ['Vessel', context.vesselName], ['CP Date', context.cpDate], ['DEL', context.delivery], ['RE DEL', context.redelivery]].map(([key, value]) => (
                <div key={key} className={rpc.icRow}><span className={rpc.icK}>{key}</span><span className={rpc.icV}>{value || '—'}</span></div>
              ))}
            </div>
          </div>

          <Card num="1" title="Invoice Details">
            <div className={fi.grid3}>
              <FormSelect id="shipOwner" label={<Req>Invoicing Company</Req>} value={form.shipOwner} options={ownerOptions} onChange={(value) => updateField('shipOwner', value)} />
              <FormSelect id="invType" label={<Req>Invoice Type</Req>} value={form.invType} options={invTypeOptions} onChange={(value) => updateField('invType', value)} />
              <TextField id="atten" label={<Req>Attn</Req>} value={form.atten} onChange={(value) => updateField('atten', value)} />
            </div>
            <div className={`${fi.grid3} ${fi.mt14}`}>
              <TextField id="invoiceNo" label={<Req>Invoice Number</Req>} value={form.invoiceNo} onChange={(value) => updateField('invoiceNo', value)} />
              <DateField id="invoiceDate" label={<Req>Invoice Date</Req>} value={form.invoiceDate} onChange={(value) => updateField('invoiceDate', value)} />
              <DateField id="dueDate" label="Due Date" value={form.dueDate} onChange={(value) => updateField('dueDate', value)} />
            </div>
            <div className={`${fi.grid3} ${fi.mt14}`}>
              <TextField id="paymentTerms" label={<Req>Payment Terms</Req>} value={form.paymentTerms} onChange={(value) => updateField('paymentTerms', value)} />
              <TextField id="delDate" label="Delivery Date" value={context.delDate} readOnly />
              <TextField id="reDelDate" label="Re Delivery Date" value={context.reDelDate} readOnly />
            </div>
            <div className={fi.mt14}>
              <Field id="remarks" label="Description" className={fi.field}>
                <textarea id="remarks" className={fi.textarea} value={form.remarks || ''} onChange={(event) => updateField('remarks', event.target.value)} />
              </Field>
            </div>
            <div className={`${fi.grid3} ${fi.mt14}`}>
              <TextField
                id="grossAmt"
                label={`${amountLabel} (${currencyLabel})`}
                value={form.grossAmt === '' || form.grossAmt == null ? '' : amount(String(form.grossAmt).replace(/,/g, ''))}
                readOnly
              />
            </div>
          </Card>

          <Card num="2" title="Exchange & Banking">
            <div className={fi.grid3}>
              <TextField id="exchangeRate" label={<Req>Exchange Rate</Req>} value={form.exchangeRate} onChange={(value) => updateField('exchangeRate', value)} />
              <DateField id="exchangeDate" label={<Req>Exchange Date</Req>} value={form.exchangeDate} onChange={(value) => updateField('exchangeDate', value)} />
              <FormSelect id="exchangeCurrency" label={<Req>Exchange To Currency</Req>} value={form.exchangeCurrency} options={currencyOptions} onChange={(value) => updateField('exchangeCurrency', value)} />
            </div>
            <div className={`${fi.grid3} ${fi.mt14}`}>
              <FormSelect id="nob" label="Banking Details" value={form.nob} options={bankingOptions} onChange={(value) => updateField('nob', value)} />
            </div>
            <BankingPanel detail={bankingDetail} />
          </Card>

          <Card num="3" title="Adjustments">
            {lines.map((section) => (
              <LineSection
                key={section.title}
                {...section}
                costOptions={costOptions}
                fixtureOptions={fixtureOptions}
                vesselOptionsFor={vesselOptionsFor}
              />
            ))}
          </Card>

          <Card num="4" title="Tax">
            <TaxApplySwitch
              applicable={taxEnabled}
              gst={gstMode}
              onApplicable={(on) => updateField('taxApplicable', on ? '1' : '2')}
              onType={(type) => updateField('gstVat', String(type))}
            />
            {taxEnabled && gstMode ? (
              <div className={`${fi.grid3} ${fi.mt14}`}>
                {[
                  ['sgstPercent', 'SGST %', totals.sgstAmount, sgstCgstLocked],
                  ['cgstPercent', 'CGST %', totals.cgstAmount, sgstCgstLocked],
                  ['igstPercent', 'IGST %', totals.igstAmount, igstLocked],
                ].map(([key, label, taxAmount, locked]) => (
                  <Field key={key} id={key} label={label} className={fi.field}>
                    <div className={tc.taxPair}>
                      <input id={key} className={fi.input} value={form[key] || ''} readOnly={locked} onChange={(event) => updateGst(key, event.target.value)} />
                      <input className={`${fi.input} ${negClass(taxAmount)}`} readOnly aria-label={`${label} amount`} value={amount(taxAmount)} />
                    </div>
                  </Field>
                ))}
              </div>
            ) : null}
            {taxEnabled && !gstMode ? (
              <div className={`${fi.grid3} ${fi.mt14}`}>
                <Field id="vatPercent" label="VAT %" className={fi.field}>
                  <div className={tc.taxPair}>
                    <input id="vatPercent" className={fi.input} value={form.vatPercent || ''} onChange={(event) => updateField('vatPercent', event.target.value)} />
                    <input className={`${fi.input} ${negClass(totals.vatAmount)}`} readOnly aria-label="VAT amount" value={amount(totals.vatAmount)} />
                  </div>
                </Field>
              </div>
            ) : null}
          </Card>

          {/* Spot pattern: the title scrolls with the page; the tiles dock to the bottom of the screen until their section is reached. */}
          <div ref={summary.headRef} className={fi.payableSummaryInPlaceHead}>
            <span className={fi.cardNum}>5</span>
            <div className={fi.cardTitle}>Payable Summary</div>
          </div>
          <section
            ref={summary.cardRef}
            className={[fi.card, fi.stickyPayableSummary, tc.noDockPhone, summary.stuck ? fi.stickyPayableSummaryStuck : ''].filter(Boolean).join(' ')}
          >
            <div className={`${fi.summaryTiles} ${tc.tiles2}`}>
              <div className={`${fi.summaryTile} ${fi.tileNavy}`}>
                <div className={fi.stLabel}>{netLabel}</div>
                <div className={fi.stValue}>{amount(totals.netPayable)}</div>
              </div>
              <div className={`${fi.summaryTile} ${fi.tileOrange}`}>
                <div className={fi.stLabel}>Amount Payable (After Tax)</div>
                <div className={fi.stValue}>{amount(totals.netPayableTax)}</div>
              </div>
            </div>
          </section>

          <Card num="6" title="Documents & Approval">
            <AttachmentDropzone
              files={attachFiles}
              existing={savedAttachments(existingUpload, existingUploadName)}
              onAddFiles={(added) => setAttachFiles((current) => [...current, ...added])}
              onRemoveFile={(index) => setAttachFiles((current) => current.filter((_, i) => i !== index))}
            />
            <div className={`${fi.field} ${rpc.approverField} ${fi.mt14}`} data-field="selApprovers">
              <span className={fi.fieldLabel}>Level 1 Approver</span>
              <CountryMultiSelect
                options={context.approvers || []}
                value={form.selApprovers || []}
                onChange={(value) => updateField('selApprovers', value)}
                placeholder="Choose Approver..."
                searchPlaceholder="Search approver…"
              />
            </div>
          </Card>

          {existingInvoices.length ? (
            <Card num="7" title="Existing Invoices">
              <TableScrollCue className={fi.tableWrap}>
                <table className={fi.existingTable}>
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
                        <td className={negClass(row.amount)}>{amount(row.amount)}</td>
                        <td><Button size="sm" variant="outline" label="Generate PDF" onClick={() => onInvoiceAction('pdf', row)} /></td>
                        <td>
                          {row.canCancel ? (
                            <Button size="sm" variant="danger" label="Cancel" onClick={() => onInvoiceAction('cancel', row)} />
                          ) : (row.status === 8 ? <span className={tc.negative}>Cancelled</span> : null)}
                        </td>
                        <td>
                          {row.canReceivePayment ? (
                            <Button size="sm" variant="primary" label="Payment Received" onClick={() => onInvoiceAction('payment', row)} />
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScrollCue>
            </Card>
          ) : null}
        </>
      ) : null}

      {loadFailed ? (
        <div className={fi.error}>
          Unable to load invoice context. <a href={backHref}>Back to Payment Grid</a>
        </div>
      ) : null}

      {paymentModal}
    </div>
  );
}
