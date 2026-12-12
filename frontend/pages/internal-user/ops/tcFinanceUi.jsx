import React, { useEffect, useRef, useState } from 'react';
import { CardSelect, RowAddButton, RowDelButton } from '@bainbridge/shared-ui';
import fi from './OpsVcFreightInvoicePage.module.css';
import rpc from './OpsVcRequestPortCostPage.module.css';
import tc from './OpsTcFinanceForms.module.css';

/**
 * Pieces the TC Contract Finance forms borrow from the Spot finance pages (Freight Invoice,
 * Request Port Cost, Hire Statement). They render with the Spot stylesheets' classes so the
 * TC pages look like their Spot equivalents; the Spot pages themselves are not touched.
 */

/** Port route chips: "A → B → C". `cls` is the page stylesheet (hire or freight), both have the chip classes. */
export function RouteChips({ cls, ports }) {
  const list = (ports || []).filter(Boolean);
  return list.map((port, index) => (
    <React.Fragment key={`${port}-${index}`}>
      {index > 0 ? (
        <svg className={cls.locArrow} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden>
          <path d="M5 12h14" />
          <path d="M13 6l6 6-6 6" />
        </svg>
      ) : null}
      <span className={cls.locChip}>{port}</span>
    </React.Fragment>
  ));
}

/**
 * Spot "Payable | On Hold" switch (Freight Invoice / Request Port Cost) carrying each page's own
 * option texts. Values are the saved payment_status codes. With no value yet neither side is
 * highlighted, like the radios it replaces.
 */
export function PaymentStatusSwitch({ value, onChange, disabled = false, payableLabel, holdLabel }) {
  const hold = value === 'payment_hold';
  const payable = value === 'payment_payable';
  return (
    <div className={[fi.statusToggle, tc.statusWide, hold ? fi.statusHold : '', disabled ? tc.locked : ''].filter(Boolean).join(' ')} role="group" aria-label="Payment status">
      {hold || payable ? <div className={fi.stThumb} /> : null}
      <button
        type="button"
        className={`${fi.stOpt} ${payable ? fi.stActive : ''}`}
        aria-pressed={payable}
        disabled={disabled}
        onClick={() => onChange('payment_payable')}
      >
        {payableLabel}
      </button>
      <button
        type="button"
        className={`${fi.stOpt} ${hold ? fi.stActive : ''}`}
        aria-pressed={hold}
        disabled={disabled}
        onClick={() => onChange('payment_hold')}
      >
        {holdLabel}
      </button>
    </div>
  );
}

function scrollParent(node) {
  let current = node?.parentElement || null;
  while (current) {
    const { overflowY } = window.getComputedStyle(current);
    if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') return current;
    current = current.parentElement;
  }
  return null;
}

/**
 * Spot payable-summary pattern: the summary title scrolls with the page while the tiles dock to the
 * bottom of the viewport until their own section is reached. Returns the refs for the title and the
 * tiles card plus whether the tiles are currently docked.
 */
export function useStickySummary(ready) {
  const headRef = useRef(null);
  const cardRef = useRef(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => {
    const head = headRef.current;
    if (!ready || !head || typeof IntersectionObserver === 'undefined') {
      setStuck(false);
      return undefined;
    }
    const observer = new IntersectionObserver(
      ([entry]) => setStuck(!entry.isIntersecting),
      { root: scrollParent(cardRef.current || head), threshold: 0 },
    );
    observer.observe(head);
    return () => observer.disconnect();
  }, [ready]);
  return { headRef, cardRef, stuck };
}

/** Spot Hire Statement on/off pill (Ballast Bonus). `cls` is the hire stylesheet. */
export function OvalToggle({ cls, on, onToggle, label, disabled = false, children }) {
  return (
    <div className={`${cls.ovalToggle}${disabled ? ` ${tc.locked}` : ''}`}>
      <button
        type="button"
        className={`${cls.sw}${on ? ` ${cls.swOn}` : ''}`}
        onClick={onToggle}
        aria-pressed={on}
        aria-label={label}
        disabled={disabled}
      >
        <span className={cls.kb} />
      </button>
      <span className={cls.otLabel}>{label}</span>
      {children}
    </div>
  );
}

/**
 * Spot Freight Invoice GST / VAT block: a Yes / No switch plus a GST | VAT segmented control,
 * under the page's own label. onApplicable(true | false); onType(1 = GST, 2 = VAT).
 */
export function TaxApplySwitch({ label, applicable, gst, disabled = false, onApplicable, onType }) {
  return (
    <div className={fi.applyBlock}>
      <div className={fi.applyLabel}>{label}</div>
      <div className={fi.applyRow}>
        <div className={`${fi.toggleGroup}${disabled ? ` ${tc.locked}` : ''}`}>
          <button
            type="button"
            className={`${fi.toggleSwitch} ${applicable ? fi.toggleOn : ''}`}
            aria-pressed={applicable}
            aria-label={label}
            disabled={disabled}
            onClick={() => onApplicable(!applicable)}
          >
            <span className={fi.toggleKnob} />
          </button>
          <span className={fi.toggleText}>{applicable ? 'Yes' : 'No'}</span>
        </div>
        <div className={`${fi.segToggle} ${applicable && !disabled ? '' : fi.segDisabled}`} role="group" aria-label="Tax type">
          <button type="button" className={`${fi.segOpt} ${applicable && gst ? fi.segActive : ''}`} disabled={!applicable || disabled} onClick={() => onType(1)}>
            GST
          </button>
          <button type="button" className={`${fi.segOpt} ${applicable && !gst ? fi.segActive : ''}`} disabled={!applicable || disabled} onClick={() => onType(2)}>
            VAT
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Row dropdown. Option ids are made unique (index + value) because cost-type codes can repeat;
 * like the browser select it replaced, the first option with the saved value is shown.
 * Blank-value options are dropped: the control has its own "Select".
 */
export function RowSelect({ value, options, onChange, label }) {
  const real = options.filter((o) => String(o.value ?? '') !== '');
  const list = [{ id: '', name: 'Select' }, ...real.map((o, i) => ({ id: `${i}|${o.value}`, name: o.label }))];
  const hit = real.findIndex((o) => String(o.value) === String(value ?? ''));
  let selected = '';
  if (value !== '' && value != null) selected = hit >= 0 ? list[hit + 1].id : String(value);
  const pick = (id) => {
    const m = /^(\d+)\|/.exec(id || '');
    onChange(m ? String(real[Number(m[1])].value) : (id || ''));
  };
  return (
    <div className={`${fi.cardSelect} ${rpc.adjSelect}`}>
      <CardSelect value={selected} options={list} placeholder="Select" ariaLabel={label} align="start" onChange={pick} />
    </div>
  );
}

/**
 * Spot Request Port Cost adjustment rows: ADD / LESS tag, column heads, one grid row per line.
 * `costKey` names the row's cost-type field (costType or orcId). `multiline` keeps a page's
 * description box as it was: a text area (Other Invoice) or a one-line input (Payment Advice);
 * `addLabel` keeps the page's add-row button text.
 */
export function LineSection({
  tag, title, rows, costKey = 'costType', costOptions, fixtureOptions = [], vesselOptionsFor, adjustment = false,
  onFixture, onAdd, onRemove, onUpdate, multiline = false, addLabel,
}) {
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
          <RowSelect label={`${title} cost type`} value={row[costKey]} options={costOptions} onChange={(value) => onUpdate(row.id, { [costKey]: value })} />
          {adjustment ? (
            <>
              <RowSelect label={`${title} fixture no`} value={row.fixtureNo} options={fixtureOptions} onChange={(value) => onFixture(row.id, value)} />
              <RowSelect label={`${title} vessel`} value={row.vessel} options={vesselOptionsFor(row)} onChange={(value) => onUpdate(row.id, { vessel: value })} />
            </>
          ) : null}
          {multiline ? (
            <textarea
              className={`${fi.input} ${tc.rowText}`}
              rows={1}
              value={row.description}
              placeholder="Description…"
              aria-label={`${title} description`}
              onChange={(event) => onUpdate(row.id, { description: event.target.value })}
            />
          ) : (
            <input
              className={fi.input}
              value={row.description}
              placeholder="Description…"
              aria-label={`${title} description`}
              onChange={(event) => onUpdate(row.id, { description: event.target.value })}
            />
          )}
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
        <RowAddButton label={addLabel} aria-label={`Add ${title} row`} onClick={onAdd} />
      </div>
    </div>
  );
}
