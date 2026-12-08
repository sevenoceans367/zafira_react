import React from 'react';
import { CardSelect } from '@bainbridge/shared-ui';
import { hasDateValue } from '../../../services/tcEstimates.js';
import { Field, TableCardSelect } from './tcRecapUi.jsx';
import styles from './TcPages.module.css';

/**
 * Legacy vendor options (#selVendor: active vendors, value CODE, label "NAME ( CODE )") plus a stored code that is no
 * longer listed, so a save never drops it silently. Legacy stores '0' for "no vendor".
 */
function vendorOptionsWith(options, value) {
  const current = value == null ? '' : String(value);
  if (!current || current === '0' || options.some((opt) => String(opt.id) === current)) return options;
  return [...options, { id: current, name: current }];
}
/** Optional vendors: Legacy's list starts with "---Select from list---" (value ''), so a pick can be cleared. */
const withClear = (options) => [{ id: '', name: 'Select from list' }, ...options];
const vendorValue = (value) => (value == null || String(value) === '0' ? '' : String(value));

/**
 * Legacy worksheet TC In vendors: the final hire-age vendor (selTCVendor, required on trip 1, U:1816) and each
 * TC In hire's add comm / broker comm vendor (selTCAddCoVendor / selTCBroComVendor, U:1235-1338).
 * The pickers are the TC Recap's CardSelect (dropdowns in a portal, so a table or section never clips them).
 */
export function TcInVendorFields({ tcIn, options, finalLocked, onChange, readOnly = false, tableWrapClassName = '' }) {
  const hires = tcIn?.hires || [];
  // TC Ops worksheet phones: the table sits in its own scroll container when a class is given.
  const wrapTable = (table) => (tableWrapClassName ? <div className={tableWrapClassName}>{table}</div> : table);
  const patchHire = (index, patch) => {
    const patchRows = (rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row));
    const periods = tcIn?.periods;
    onChange({
      hires: patchRows(hires),
      // The Hire Recap popup opens from periods[0].hires and copies them back on Apply, so keep both in step.
      ...(periods?.[0]?.hires
        ? { periods: [{ ...periods[0], hires: patchRows(periods[0].hires) }, ...periods.slice(1)] }
        : {}),
    });
  };
  return (
    <div style={{ marginTop: 12 }}>
      <div className={styles.formGrid}>
        <Field label="Final Hire-age Vendor *" className={`${styles.wsVendorField} ${styles.wsFinalVendor}`}>
          <CardSelect
            options={vendorOptionsWith(options, tcIn?.finalVendor)}
            value={vendorValue(tcIn?.finalVendor)}
            onChange={(v) => onChange({ finalVendor: v || '' })}
            placeholder="Select from list"
            ariaLabel="Final Hire-age Vendor"
            disabled={finalLocked || readOnly}
          />
          {finalLocked ? (
            <span className={styles.muted}>Locked: a hire statement has been sent for approval.</span>
          ) : null}
        </Field>
      </div>
      {hires.length ? wrapTable(
        <div className={styles.fieldGrid} style={{ '--cols': '1.2fr 1fr 1fr', marginTop: 8 }}>
          <div className={styles.fgHead}>TC In hire</div>
          <div className={styles.fgHead}>Add Comm Vendor</div>
          <div className={styles.fgHead}>Owner side Broker Vendor</div>
          {hires.map((row, index) => (
            <React.Fragment key={`tcin-vendor-${index}`}>
              <div className={`${styles.fgCell} ${styles.wsHireDates}`}>
                {`${hasDateValue(row.deliveryDate) ? row.deliveryDate : '—'} to ${hasDateValue(row.redeliveryDate) ? row.redeliveryDate : '—'}`}
              </div>
              <div className={styles.fgCell}>
                <TableCardSelect
                  options={vendorOptionsWith(withClear(options), row.addCommVendor)}
                  value={vendorValue(row.addCommVendor)}
                  onChange={(v) => patchHire(index, { addCommVendor: v || '' })}
                  placeholder="Select from list"
                  ariaLabel={`TC In hire ${index + 1} add comm vendor`}
                  disabled={readOnly}
                />
              </div>
              <div className={styles.fgCell}>
                <TableCardSelect
                  options={vendorOptionsWith(withClear(options), row.brokerVendor)}
                  value={vendorValue(row.brokerVendor)}
                  onChange={(v) => patchHire(index, { brokerVendor: v || '' })}
                  placeholder="Select from list"
                  ariaLabel={`TC In hire ${index + 1} owner side broker vendor`}
                  disabled={readOnly}
                />
              </div>
            </React.Fragment>
          ))}
        </div>,
      ) : null}
    </div>
  );
}

/** Legacy #selOwRel (owner-related cost, value LASER_CODE); free text saved earlier stays selectable. */
export function OwnerRelatedSelect({ value, onChange, options, label }) {
  const current = value == null ? '' : String(value);
  const listed = !current || options.some((opt) => String(opt.id) === current);
  return (
    <select aria-label={label} value={current} onChange={(e) => onChange(e.target.value)}>
      <option value="">Select</option>
      {listed ? null : <option value={current}>{current}</option>}
      {options.map((opt, index) => (
        <option key={`${index}-${opt.id}`} value={opt.id}>{opt.name}</option>
      ))}
    </select>
  );
}
