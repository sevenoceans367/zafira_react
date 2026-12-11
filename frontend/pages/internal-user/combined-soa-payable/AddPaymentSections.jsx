import React, { useEffect, useRef } from 'react';
import { AttachmentDropzone, Button, CardSelect, DmyDateInput, Field } from '@bainbridge/shared-ui';
import { exchangeAmount, exchangeRate, formatMoney, lineTotals } from './groupPaymentForm.js';
/* Shared Invoices/Payments card system (Freight Invoice, Operational Costs Payment). */
import fi from '../ops/OpsVcFreightInvoicePage.module.css';
import s from './AddPaymentSections.module.css';

function Required({ children }) {
  return <>{children} <span className={fi.req}>*</span></>;
}

export function SectionCard({ num, title, children }) {
  return (
    <section className={fi.card}>
      <div className={fi.cardHead}>
        <div className={fi.cardTitleRow}>
          <span className={fi.cardNum}>{num}</span>
          <h2 className={`${fi.cardTitle} ${s.cardTitle}`}>{title}</h2>
        </div>
      </div>
      {children}
    </section>
  );
}

export function SelectField({ id, label, value, options, onChange, required, disabled }) {
  return (
    <Field id={id} label={required ? <Required>{label}</Required> : label} className={fi.field}>
      <div className={fi.cardSelect}>
        <CardSelect
          id={id}
          value={value}
          options={options}
          placeholder="Select"
          ariaLabel={label}
          align="start"
          onChange={onChange}
          disabled={disabled}
        />
      </div>
    </Field>
  );
}

function DateField({ id, label, value, onChange, required, disabled }) {
  return (
    <Field id={id} label={required ? <Required>{label}</Required> : label} className={fi.field}>
      <DmyDateInput id={id} value={value} onChange={onChange} disabled={disabled} />
    </Field>
  );
}

function BankDetails({ bank }) {
  if (!bank) return null;
  const rows = [
    ['Address', bank.address],
    ['Beneficiary A/C No.', bank.accountNo],
    ['Beneficiary Bank', bank.bankName || bank.name],
    ['Beneficiary Bank Address', bank.bankAddress],
    ['Beneficiary Bank Swift Code', bank.swiftCode],
    ['IBAN No.', bank.ibanNo],
    ['IBAN Remarks', bank.ibanRemarks],
    ['US Correspondent Bank', bank.usCorresBank],
  ];
  return (
    <div className={s.bankPanel}>
      <div className={s.bankTitle}>Banking Details</div>
      <dl className={s.bankGrid}>
        {rows.map(([label, value]) => (
          <div key={label} className={s.bankRow}><dt>{label}</dt><dd>{value || '—'}</dd></div>
        ))}
      </dl>
    </div>
  );
}

/**
 * Card 1. `children` are the leading fields (Vendor, Contract Type, Year or Business Type).
 * `createBankingHref` replaces the Banking Details select when the vendor has no bank accounts.
 */
export function PaymentDetailsCard({ form, onChange, currencies, banking, banksDisabled, createBankingHref, disabled, children }) {
  const bank = banking.find(({ id }) => String(id) === String(form.bankingId));
  return (
    <SectionCard num="1" title="Payment Details">
      <div className={fi.grid4}>
        {children}
        <DateField id="gpPaymentDate" label="Payment / SOA Date" required value={form.paymentDate} onChange={(value) => onChange('paymentDate', value)} disabled={disabled} />
      </div>
      <div className={`${fi.grid4} ${fi.mt14}`}>
        <SelectField id="gpCurrency" label="Exchange Currency" value={form.exchangeCurrency} options={currencies} onChange={(value) => onChange('exchangeCurrency', value)} disabled={disabled} />
        <DateField id="gpExchangeDate" label="Exchange Date" value={form.exchangeDate} onChange={(value) => onChange('exchangeDate', value)} disabled={disabled} />
        <Field id="gpRate" label="Exchange Rate" className={fi.field}>
          <input id="gpRate" className={fi.input} value={form.exchangeRate} inputMode="decimal" onChange={(event) => onChange('exchangeRate', event.target.value)} readOnly={disabled} />
        </Field>
        {createBankingHref ? (
          <Field id="gpBanking" label={<Required>Banking Details</Required>} className={fi.field}>
            <Button
              variant="outline"
              icon="plus"
              label="Create Banking Details"
              title="This vendor has no bank accounts. Opens the vendor in a new tab; the list here updates when you come back."
              href={createBankingHref}
              target="_blank"
              rel="noopener"
            />
          </Field>
        ) : (
          <SelectField
            id="gpBanking"
            label="Banking Details"
            required
            value={form.bankingId}
            options={banking.map(({ id, label }) => ({ id, name: label }))}
            onChange={(value) => onChange('bankingId', value)}
            disabled={disabled || banksDisabled}
          />
        )}
      </div>
      <BankDetails bank={bank} />
    </SectionCard>
  );
}

function LineFiles({ line, onChange, disabled, label }) {
  const inputRef = useRef(null);
  const files = line.files || [];
  return (
    <div className={s.lineFiles}>
      {files.map((file, index) => (
        <div className={s.lineFile} key={file.name + '-' + index}>
          <span className={s.lineFileName} title={file.name}>{file.name}</span>
          {!disabled ? (
            <button type="button" className={s.lineFileDel} aria-label={'Remove ' + file.name} onClick={() => onChange({ files: files.filter((_, i) => i !== index) })}>×</button>
          ) : null}
        </div>
      ))}
      <input
        type="file"
        ref={inputRef}
        aria-label={'Files for ' + label}
        hidden
        multiple
        onChange={(event) => {
          onChange({ files: [...files, ...event.target.files] });
          event.target.value = '';
        }}
      />
      <button type="button" className={s.attachBtn} aria-label={'Attach files to ' + label} onClick={() => inputRef.current?.click()} disabled={disabled}>
        <i className="bi bi-paperclip" aria-hidden /> Attach
      </button>
    </div>
  );
}

/** On phones each row becomes a card, so every cell carries its column name. */
function Cell({ label, className, title, children }) {
  return (
    <td className={className} title={title}>
      <span className={s.cellLabel} aria-hidden>{label}</span>
      {children}
    </td>
  );
}

function CostItemRow({ line, index, copyHelpers, disabled, onChange, rate }) {
  const label = 'cost item ' + (index + 1) + (line.voyageNo ? ' (' + line.voyageNo + ')' : '');
  const input = (name, field, extra = {}) => (
    <input
      className={s.cellInput}
      aria-label={name + ' for ' + label}
      value={line[field] ?? ''}
      disabled={disabled}
      onChange={(event) => {
        const value = event.target.value;
        const patch = { [field]: value };
        // Legacy Spot Add (setamtinActAmt / setValinRemarks) copies these as the user types.
        if (copyHelpers && field === 'invoiceAmount') patch.actual = value;
        if (copyHelpers && field === 'paymentNo') patch.remarks = value;
        onChange(patch);
      }}
      {...extra}
    />
  );

  return (
    <tr className={line.selected ? s.selected : undefined}>
      <td className={s.checkCell}>
        <input type="checkbox" checked={line.selected} disabled={disabled} onChange={(event) => onChange({ selected: event.target.checked })} aria-label={'Select ' + label} />
      </td>
      <Cell label="Voy No" className={s.voyCell}>{line.voyageNo || '—'}</Cell>
      <Cell label="Vessel">{line.vessel || '—'}</Cell>
      <Cell label="Cost Desc" className={s.descCell} title={line.costDesc || undefined}>{line.costDesc || '—'}</Cell>
      <Cell label="Cost Type">{line.costType || '—'}</Cell>
      <Cell label="Vendor Inv Amt">{input('Vendor invoice amount', 'invoiceAmount', { inputMode: 'decimal', placeholder: '0.00' })}</Cell>
      <Cell label="Vendor Inv Date" className={s.dateCell}>
        <DmyDateInput
          id={'gpInvoiceDate-' + index}
          ariaLabel={'Vendor invoice date for ' + label}
          value={line.invoiceDate ?? ''}
          onChange={(value) => onChange({ invoiceDate: value })}
          disabled={disabled}
        />
      </Cell>
      <Cell label="Payment No">{input('Payment No', 'paymentNo', { placeholder: '—' })}</Cell>
      <Cell label="Estimated" className={s.numCell} title="Estimated (USD)">{formatMoney(line.estimated)}</Cell>
      <Cell label="Actual" className={s.numCell}>{input('Actual amount', 'actual', { inputMode: 'decimal', placeholder: '0.00' })}</Cell>
      <Cell label="X-Rate" className={s.numCell}>{formatMoney(exchangeAmount(line.actual, rate))}</Cell>
      <Cell label="Remarks">{input('Remarks', 'remarks', { placeholder: 'Remarks' })}</Cell>
      <Cell label="Attachments"><LineFiles line={line} onChange={onChange} disabled={disabled} label={label} /></Cell>
    </tr>
  );
}

function Tile({ label, value, code }) {
  return (
    <div className={`${fi.summaryTile} ${fi.tileGrey}`}>
      <div className={fi.stLabel}>{label}</div>
      <div className={fi.stValue}>{formatMoney(value)} <span className={s.curCode}>{code}</span></div>
    </div>
  );
}

/** Card 2. Totals count only the ticked items (Legacy getExchangeAmountCal). */
export function CostItemsCard({ lines, onChange, currency, rate, copyHelpers, disabled, emptyMessage }) {
  const parsedRate = currency ? exchangeRate(rate) : 0;
  const totals = lineTotals(lines.filter(({ selected }) => selected), parsedRate);
  return (
    <SectionCard num="2" title="Voyage Cost Items">
      {lines.length ? (
        <div className={`${fi.tableWrap} ${s.tableWrap}`} tabIndex={0} role="region" aria-label="Voyage cost items">
          <table className={s.costTable}>
            <thead>
              <tr>
                <th scope="col"><span className={s.srOnly}>Select</span></th>
                <th scope="col">Voy No</th>
                <th scope="col">Vessel</th>
                <th scope="col">Cost Desc</th>
                <th scope="col">Cost Type</th>
                <th scope="col">Vendor Inv Amt</th>
                <th scope="col">Vendor Inv Date</th>
                <th scope="col">Payment No</th>
                <th scope="col" className={s.numHead}>Estimated</th>
                <th scope="col" className={s.numHead}>Actual</th>
                <th scope="col" className={s.numHead}>X-Rate</th>
                <th scope="col">Remarks</th>
                <th scope="col">Attachments</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line, index) => (
                <CostItemRow
                  key={line.key}
                  line={line}
                  index={index}
                  copyHelpers={copyHelpers}
                  disabled={disabled}
                  onChange={(patch) => onChange(line.key, patch)}
                  rate={parsedRate}
                />
              ))}
            </tbody>
          </table>
        </div>
      ) : <div className={s.emptyBox} role="status">{emptyMessage}</div>}
      {/* Estimated and Actual are USD estimate amounts; only X-Rate is in the exchange currency. */}
      <div className={`${fi.summaryTiles} ${s.tiles}`} aria-label="Selected cost item totals">
        <Tile label="Estimated" value={totals.estimated} code="USD" />
        <Tile label="Actual" value={totals.actual} code="USD" />
        <Tile label="X-Rate" value={totals.exchange} code={currency} />
      </div>
    </SectionCard>
  );
}

/** Card 3. */
export function DocumentsCard({ remarks, onRemarksChange, files, onFilesChange, disabled }) {
  // The shared dropzone truncates long names with an ellipsis; give each the full name as a tooltip.
  const listRef = useRef(null);
  useEffect(() => {
    listRef.current?.querySelectorAll('.attachment-row > a, .attachment-row > span').forEach((node) => {
      node.title = node.textContent;
    });
  });
  return (
    <SectionCard num="3" title="Documents & Remarks">
      <div ref={listRef}>
        <AttachmentDropzone
          files={files}
          onAddFiles={(added) => onFilesChange((current) => [...current, ...added])}
          onRemoveFile={(index) => onFilesChange((current) => current.filter((_, i) => i !== index))}
          readOnly={disabled}
        />
      </div>
      <Field id="gpRemarks" label="Remarks" className={`${fi.field} ${s.remarks}`}>
        <textarea id="gpRemarks" className={`${fi.textarea} ${s.remarksInput}`} placeholder="Remarks" value={remarks} onChange={(event) => onRemarksChange(event.target.value)} readOnly={disabled} />
      </Field>
    </SectionCard>
  );
}
