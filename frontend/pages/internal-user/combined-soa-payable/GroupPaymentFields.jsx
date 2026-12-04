import React, { useEffect, useRef } from 'react';
import { AttachmentDropzone, CardSelect, DmyDateInput } from '@bainbridge/shared-ui';
import { exchangeAmount, exchangeRate, formatAmount, lineTotals } from './groupPaymentForm.js';
import styles from './AddGroupPaymentPage.module.css';

export function PaymentCard({ title, children }) {
  return (
    <section className={styles.card}>
      <div className={styles.cardHead}><h2 className={styles.cardTitle}>{title}</h2></div>
      <div className={styles.cardBody}>{children}</div>
    </section>
  );
}

export function PaymentSelect({ id, label, value, options, onChange, required, disabled }) {
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{label}{required ? <span className={styles.req}> *</span> : null}</label>
      <div className={styles.cardSelect}>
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
    </div>
  );
}

function BankingPanel({ bank }) {
  if (!bank) return null;
  const fields = [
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
    <dl className={styles.bankPanel}>
      {fields.map(([label, value]) => (
        <div key={label}><dt>{label}</dt><dd>{value || '—'}</dd></div>
      ))}
    </dl>
  );
}

export function PaymentDetails({ form, onChange, currencies, banking, disabled = false, banksDisabled = false, children }) {
  const bankOptions = banking.map(({ id, label }) => ({ id, name: label }));
  const bank = banking.find(({ id }) => String(id) === String(form.bankingId));
  return (
    <PaymentCard title="Payment Details">
      <div className={styles.grid4}>
        {children}
        <div className={styles.field}>
          <label htmlFor="gpPaymentDate">Payment/SOA Date <span className={styles.req}>*</span></label>
          <DmyDateInput id="gpPaymentDate" value={form.paymentDate} onChange={(value) => onChange('paymentDate', value)} disabled={disabled} />
        </div>
        <PaymentSelect
          id="gpCurrency"
          label="Exchange Currency"
          value={form.exchangeCurrency}
          options={currencies}
          onChange={(value) => onChange('exchangeCurrency', value)}
          disabled={disabled}
        />
        <div className={styles.field}>
          <label htmlFor="gpExchangeDate">Exchange Date</label>
          <DmyDateInput id="gpExchangeDate" value={form.exchangeDate} onChange={(value) => onChange('exchangeDate', value)} disabled={disabled} />
        </div>
        <div className={styles.field}>
          <label htmlFor="gpRate">Exchange Rate</label>
          <input id="gpRate" value={form.exchangeRate} inputMode="decimal" onChange={(event) => onChange('exchangeRate', event.target.value)} readOnly={disabled} />
        </div>
        <PaymentSelect
          id="gpBanking"
          label="Banking Details"
          value={form.bankingId}
          options={bankOptions}
          required
          onChange={(value) => onChange('bankingId', value)}
          disabled={disabled || banksDisabled}
        />
      </div>
      <BankingPanel bank={bank} />
    </PaymentCard>
  );
}

function LineAttachments({ line, onChange, disabled, label }) {
  const inputRef = useRef(null);
  const { files = [], attachments = [] } = line;
  return (
    <div className={styles.lineFiles}>
      {attachments.map((item, index) => (
        <div className={styles.lineFile} key={item.file}>
          {item.url ? <a className={styles.lineFileName} title={item.name || item.file} href={item.url} target="_blank" rel="noreferrer" download={item.name}>{item.name || item.file}</a>
            : <span className={styles.lineFileName} title={item.name || item.file}>{item.name || item.file}</span>}
          {!disabled ? (
            <button type="button" aria-label={'Remove ' + (item.name || item.file)} onClick={() => onChange({ attachments: attachments.filter((_, i) => i !== index) })}>×</button>
          ) : null}
        </div>
      ))}
      {files.map((file, index) => (
        <div className={styles.lineFile} key={file.name + '-' + index}>
          <span className={styles.lineFileName} title={file.name}>{file.name}</span>
          {!disabled ? (
            <button type="button" aria-label={'Remove ' + file.name} onClick={() => onChange({ files: files.filter((_, i) => i !== index) })}>×</button>
          ) : null}
        </div>
      ))}
      {!disabled ? (
        <>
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
          <button type="button" className={styles.attachBtn} aria-label={'Attach files to ' + label} onClick={() => inputRef.current?.click()}>
            <i className="bi bi-paperclip" aria-hidden /> Attach
          </button>
        </>
      ) : !attachments.length && !files.length ? '—' : null}
    </div>
  );
}

function LineCell({ label, className, children }) {
  return (
    <td className={className}>
      <span className={styles.mobileCellLabel} aria-hidden>{label}</span>
      {children}
    </td>
  );
}

function CostLine({ line, index, selecting, copyHelpers, disabled, onChange, rate, exchangeLabel }) {
  const label = 'cost line ' + (index + 1) + (line.voyageNo ? ' (' + line.voyageNo + ')' : '');
  const editor = (name, field, extra = {}) => disabled ? (line[field] === '' ? '—' : line[field] ?? '—') : (
    <input
      aria-label={name + ' for ' + label}
      value={line[field] ?? ''}
      onChange={(event) => {
        const value = event.target.value;
        const patch = { [field]: value };
        if (copyHelpers && field === 'invoiceAmount') patch.actual = value;
        if (copyHelpers && field === 'paymentNo') patch.remarks = value;
        onChange(patch);
      }}
      {...extra}
    />
  );

  return (
    <tr className={selecting && line.selected ? styles.selected : undefined}>
      {selecting ? (
        <LineCell className={styles.checkCell}>
          <label>
            <input type="checkbox" checked={line.selected} disabled={disabled} onChange={(event) => onChange({ selected: event.target.checked })} aria-label={'Select ' + label} />
            <span className={styles.mobileCellLabel}>Select cost line</span>
          </label>
        </LineCell>
      ) : null}
      <LineCell label="Voy No">{line.voyageNo || '—'}</LineCell>
      <LineCell label="Vessel">{line.vessel || '—'}</LineCell>
      <LineCell label="Cost Desc">{line.costDesc || '—'}</LineCell>
      <LineCell label="Cost Type">{line.costType || '—'}</LineCell>
      <LineCell label="Vendor Inv Amt">
        {editor('Vendor invoice amount', 'invoiceAmount', { inputMode: 'decimal' })}
      </LineCell>
      <LineCell label="Vendor Inv Date">
        {disabled ? line.invoiceDate || '—' : (
          <DmyDateInput
            id={'gpInvoiceDate-' + index}
            ariaLabel={'Vendor invoice date for ' + label}
            value={line.invoiceDate ?? ''}
            onChange={(value) => onChange({ invoiceDate: value })}
          />
        )}
      </LineCell>
      <LineCell label="Payment No">{editor('Payment No', 'paymentNo')}</LineCell>
      <LineCell label="Estimated (USD)" className={styles.numCell}>{formatAmount(line.estimated)}</LineCell>
      <LineCell label="Actual (USD)" className={styles.numCell}>
        {editor('Actual amount', 'actual', { inputMode: 'decimal' })}
      </LineCell>
      <LineCell label={exchangeLabel} className={styles.numCell}>{formatAmount(exchangeAmount(line.actual, rate))}</LineCell>
      <LineCell label="Remarks">{editor('Remarks', 'remarks')}</LineCell>
      <LineCell label="Attachments"><LineAttachments line={line} onChange={onChange} disabled={disabled} label={label} /></LineCell>
    </tr>
  );
}

// copyHelpers: Legacy Spot Add only (setamtinActAmt / setValinRemarks). TC Add and the detail page have none.
export function PaymentLines({ lines, onChange, currency, rate, selecting = false, copyHelpers = false, disabled = false, emptyMessage }) {
  const parsedRate = currency ? exchangeRate(rate) : 0;
  const totals = lineTotals(selecting ? lines.filter(({ selected }) => selected) : lines, parsedRate);
  const exchangeLabel = 'EX' + (currency ? ' (' + currency + ')' : '');
  return (
    <PaymentCard title="Voyage Cost Lines">
      {lines.length ? (
        <div className={styles.costWrap} tabIndex={0} role="region" aria-label="Voyage cost lines">
          <table className={styles.costTable}>
            <thead>
              <tr>
                {selecting ? <th scope="col">Select</th> : null}
                <th scope="col">Voy No</th>
                <th scope="col">Vessel</th>
                <th scope="col">Cost Desc</th>
                <th scope="col">Cost Type</th>
                <th scope="col">Vendor Inv Amt</th>
                <th scope="col">Vendor Inv Date</th>
                <th scope="col">Payment No</th>
                <th scope="col">Estimated (USD)</th>
                <th scope="col">Actual (USD)</th>
                <th scope="col">{exchangeLabel}</th>
                <th scope="col">Remarks</th>
                <th scope="col">Attachments</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line, index) => (
                <CostLine
                  key={line.key ?? line.reqId}
                  line={line}
                  index={index}
                  selecting={selecting}
                  copyHelpers={copyHelpers}
                  disabled={disabled}
                  onChange={(patch) => onChange(line.key ?? line.reqId, patch)}
                  rate={parsedRate}
                  exchangeLabel={exchangeLabel}
                />
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className={styles.emptyLines} role="status">{emptyMessage}</p>}
      <dl className={styles.totals} aria-label="Cost line totals">
        <div><dt>Estimated (USD)</dt><dd>{formatAmount(totals.estimated)}</dd></div>
        <div><dt>Actual (USD)</dt><dd>{formatAmount(totals.actual)}</dd></div>
        <div><dt>{exchangeLabel}</dt><dd>{formatAmount(totals.exchange)}</dd></div>
      </dl>
    </PaymentCard>
  );
}

export function PaymentAttachments({ remarks, onRemarksChange, files, onFilesChange, attachments = [], onAttachmentsChange, disabled, children }) {
  // The shared dropzone already truncates names with an ellipsis; give each the full name as a tooltip.
  const listRef = useRef(null);
  useEffect(() => {
    listRef.current?.querySelectorAll('.attachment-row > a, .attachment-row > span').forEach((node) => {
      node.title = node.textContent;
    });
  });
  return (
    <PaymentCard title="Attachments & Remarks">
      <div ref={listRef}>
      <AttachmentDropzone
        files={files}
        onAddFiles={(added) => onFilesChange((current) => [...current, ...added])}
        onRemoveFile={(index) => onFilesChange((current) => current.filter((_, i) => i !== index))}
        existing={attachments}
        onRemoveExisting={(_, index) => onAttachmentsChange((current) => current.filter((_, i) => i !== index))}
        readOnly={disabled}
      />
      </div>
      <div className={`${styles.field} ${styles.remarks}`}>
        <label htmlFor="gpRemarks">Remarks</label>
        <textarea id="gpRemarks" value={remarks} onChange={(event) => onRemarksChange(event.target.value)} readOnly={disabled} />
      </div>
      {children}
    </PaymentCard>
  );
}
