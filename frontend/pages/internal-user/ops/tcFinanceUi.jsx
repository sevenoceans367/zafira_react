import React, { useEffect, useRef, useState } from 'react';
import fi from './OpsVcFreightInvoicePage.module.css';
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
