import React from 'react';
import { hasDateValue } from '../../../services/tcEstimates.js';
import styles from './TcPages.module.css';

/**
 * A Legacy vendor picker (#selVendor: active vendors, value CODE, label "NAME ( CODE )").
 * A stored code that is no longer listed still shows, so a save never drops it silently.
 */
export function VendorSelect({ value, onChange, options, disabled = false, label }) {
  const current = value == null ? '' : String(value);
  const listed = !current || options.some((opt) => String(opt.id) === current);
  return (
    <select aria-label={label} value={current} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
      <option value="">---Select from list---</option>
      {listed ? null : <option value={current}>{current}</option>}
      {options.map((opt, index) => (
        <option key={`${index}-${opt.id}`} value={opt.id}>{opt.name}</option>
      ))}
    </select>
  );
}

/**
 * Legacy worksheet TC In vendors: the final hire-age vendor (selTCVendor, required on trip 1, U:1816) and each
 * TC In hire's add comm / broker comm vendor (selTCAddCoVendor / selTCBroComVendor, U:1235-1338).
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
        <div className={styles.field}>
          <label>Final Hire-age Vendor *</label>
          <VendorSelect
            label="Final Hire-age Vendor"
            value={tcIn?.finalVendor}
            options={options}
            disabled={finalLocked || readOnly}
            onChange={(v) => onChange({ finalVendor: v })}
          />
          {finalLocked ? (
            <span className={styles.muted}>Locked: a hire statement has been sent for approval.</span>
          ) : null}
        </div>
      </div>
      {hires.length ? wrapTable(
        <table className={styles.rowTable}>
          <thead>
            <tr><th>TC In hire</th><th>Add Comm Vendor</th><th>Owner side Broker Vendor</th></tr>
          </thead>
          <tbody>
            {hires.map((row, index) => (
              <tr key={`tcin-vendor-${index}`}>
                <td>{`${hasDateValue(row.deliveryDate) ? row.deliveryDate : '—'} to ${hasDateValue(row.redeliveryDate) ? row.redeliveryDate : '—'}`}</td>
                <td>
                  <VendorSelect
                    label={`TC In hire ${index + 1} add comm vendor`}
                    value={row.addCommVendor}
                    options={options}
                    onChange={(v) => patchHire(index, { addCommVendor: v })}
                    disabled={readOnly}
                  />
                </td>
                <td>
                  <VendorSelect
                    label={`TC In hire ${index + 1} owner side broker vendor`}
                    value={row.brokerVendor}
                    options={options}
                    onChange={(v) => patchHire(index, { brokerVendor: v })}
                    disabled={readOnly}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>,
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
