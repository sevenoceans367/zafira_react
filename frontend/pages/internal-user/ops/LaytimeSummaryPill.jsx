import React, { useEffect, useRef } from 'react';
import { Button, TextInput, useAlert } from '@bainbridge/shared-ui';
import CountryMultiSelect from '../masters/port-cost-type/CountryMultiSelect.jsx';
import { effectiveFinalAmount, finalAmountError, isBlankOrFiniteNumber } from './laytimeTankerValidation.js';
import styles from './OpsVcLaytimePage.module.css';

const iconPaths = {
  summary: <><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18M9 9v12" /></>,
  clock: <><circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" /></>,
  hourglass: <><path d="M5 4h14" /><path d="M5 20h14" /><path d="M7 4v2c0 2.5 2 4.5 5 6c-3 1.5-5 3.5-5 6v2" /><path d="M17 4v2c0 2.5-2 4.5-5 6c3 1.5 5 3.5 5 6v2" /><path d="M2 12c0-1.5.5-2.5 1.5-3" /><path d="M22 12c0-1.5-.5-2.5-1.5-3" /><path d="M2 12c0 1.5.5 2.5 1.5 3" /><path d="M22 12c0 1.5-.5 2.5-1.5 3" /></>,
  warning: <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0zM12 9v4m0 4h.01" />,
  check: <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14M22 4l-10 10-3-3" />,
  dollar: <path d="M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />,
  approver: <><circle cx="9" cy="7" r="4" /><path d="M3 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2m4-13v6m-3-3h6" /></>,
};

function Icon({ name }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {iconPaths[name]}
    </svg>
  );
}

function MetricLabel({ label, icon, tone = 'Navy' }) {
  return (
    <div className={styles.ltSumLabelPanel}>
      <span className={`${styles.ltSumIcoBox} ${styles[`ltSumIco${tone}`]}`}>
        <Icon name={icon} />
      </span>
      {label}
    </div>
  );
}

const summaryMetrics = [
  { key: 'laytimeAllowed', label: 'Laytime Allowed', icon: 'clock', time: true, editable: true },
  { key: 'actualLaytime', label: 'Actual Laytime', icon: 'hourglass', time: true },
  { key: 'demurrageRate', label: 'Demm Rate (USD/day)', icon: 'warning', tone: 'Red', editable: true },
  { key: 'despatchRate', label: 'Disp Rate (USD/day)', icon: 'check', tone: 'Green', editable: true },
  { key: 'timeToDemurrage', label: 'Time to Demm', icon: 'warning', tone: 'Red', time: true },
  { key: 'timeToDespatch', label: 'Time to Disp', icon: 'check', tone: 'Green', time: true },
  { key: 'ttlDemurrage', label: 'Demm (USD)', icon: 'dollar', tone: 'Red' },
  { key: 'ttlDespatch', label: 'Disp (USD)', icon: 'dollar', tone: 'Green' },
];

// Final amounts are Legacy's Manual Demurrage/Despatch (TTL_*_MANUAL); blank means the calculated amount is used.
const finalMetrics = [
  { key: 'ttlDemurrageManual', calcKey: 'ttlDemurrage', label: 'Final Demm (USD)', icon: 'dollar', tone: 'Red' },
  { key: 'ttlDespatchManual', calcKey: 'ttlDespatch', label: 'Final Disp (USD)', icon: 'dollar', tone: 'Green' },
];

const AMOUNT_TYPING = /^\d*\.?\d{0,2}$/;

function SummaryMetric({ metric, value, unit, disabled, onChange, onBlur }) {
  const { key, label, icon, tone, time, editable, placeholder } = metric;
  const invalid = editable && !isBlankOrFiniteNumber(value);
  const warning = tone === 'Red' && Number(String(value).replaceAll(',', '')) > 0;
  const field = editable ? (
    <TextInput
      id={key}
      className={`${styles.ltSumInp} ${invalid ? styles.cfInpInvalid : ''}`}
      inputMode="decimal"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onBlur}
      disabled={disabled}
      placeholder={placeholder ?? (time ? undefined : 'USD/day')}
      aria-label={label}
      aria-invalid={invalid}
    />
  ) : <div className={`${styles.ltSumComputed} ${warning ? styles.ltSumNegative : ''}`}>{value}</div>;
  return (
    <div className={styles.ltSumItemPanel}>
      <MetricLabel label={label} icon={icon} tone={tone} />
      <div className={styles.ltSumFieldWrap}>
        {time ? (
          <div className={styles.ltSumFieldBox}>
            {field}
            <span className={styles.ltSumHrTag}>{unit}</span>
          </div>
        ) : field}
      </div>
    </div>
  );
}

export default function LaytimeSummaryPill({
  isDry,
  open,
  onOpen,
  onClose,
  draft,
  unitShort,
  locked,
  unitUnknown,
  saving,
  approverOptions,
  setApprovers,
  onPatchDraft,
  onSendForApproval,
}) {
  const panelRef = useRef(null);
  const fabRef = useRef(null);
  const wasOpenRef = useRef(false);
  const selectedApprovers = draft.approvers ?? [];
  const selectableApprovers = [
    ...approverOptions,
    ...selectedApprovers
      .filter((id) => !approverOptions.some((option) => String(option.id) === id))
      .map((id) => ({ id, name: id })),
  ];
  const unavailable = draft.calcUnavailable;
  const historical = draft.historicalFinancials;
  const unit = unitShort === 'hrs' ? 'HR' : unitShort === 'days' ? 'DAYS' : '—';
  const computed = (key) => historical ? draft[key] || '—'
    : unavailable || (draft.financialUnknown && key !== 'actualLaytime')
    ? '—' : draft[key] || (key === 'actualLaytime' ? '—' : '0');
  const alert = useAlert();
  const detention = draft.detention === true || String(draft.detention ?? '') === '1';
  const calculatedAmount = (key) => {
    const value = computed(key);
    return value === '—' ? '' : value;
  };
  const finalDemurrage = effectiveFinalAmount(draft.ttlDemurrageManual, calculatedAmount('ttlDemurrage'));
  const finalDemurrageNumber = Number(finalDemurrage.replaceAll(',', ''));
  const finalDemurrageDisplay = finalDemurrage === '' || !Number.isFinite(finalDemurrageNumber)
    ? '—'
    : `$${finalDemurrageNumber.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  const commitFinalAmount = async ({ key, calcKey }) => {
    const message = finalAmountError(draft[key], calculatedAmount(calcKey));
    if (!message) return;
    onPatchDraft({ [key]: '' });
    await alert({ title: 'Alert', message });
  };
  const allowanceDisplay = draft.laytimeAllowed || '—';
  const summaryValues = historical ? [['Stored', 'Review']] : [
    ['Allowed', allowanceDisplay],
    ['Actual', computed('actualLaytime')],
    [isDry ? 'Demm Days' : 'Demm Hrs', computed('timeToDemurrage'), !unavailable && Number(draft.timeToDemurrage) > 0],
    ['Final Demm', finalDemurrageDisplay, finalDemurrageNumber > 0],
  ];

  useEffect(() => {
    window.addEventListener('lt-tanker-open-summary', onOpen);
    return () => window.removeEventListener('lt-tanker-open-summary', onOpen);
  }, [onOpen]);

  useEffect(() => {
    if (open) panelRef.current?.querySelector('button')?.focus({ preventScroll: true });
    else if (wasOpenRef.current) fabRef.current?.focus({ preventScroll: true });
    wasOpenRef.current = open;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const closeOnOutside = ({ target }) => {
      const formControl = target.closest?.(
        'input, select, textarea, button, label, a, td, th, [role="listbox"], .flatpickr-calendar, [data-attachment-dropzone], [data-laytime-interactive]',
      );
      if (!panelRef.current?.contains(target) && !formControl) onClose();
    };
    const closeOnEscape = (event) => {
      if (event.key === 'Escape' && !event.defaultPrevented) onClose();
    };
    document.addEventListener('mousedown', closeOnOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOnOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open, onClose]);

  if (!open) {
    return (
      <button
        ref={fabRef}
        type="button"
        className={`${styles.ltSummaryFab} ${unavailable ? styles.ltSummaryFabUnavailable : ''}`}
        onClick={onOpen}
        title={unavailable ? 'Calculations unavailable' : 'Expand laytime summary'}
        aria-expanded="false"
      >
        <Icon name="summary" />
        <div className={styles.fabVals}>
          {summaryValues.map(([label, value, warning], index) => (
            <React.Fragment key={label}>
              {index === 3 ? <div className={styles.fabValDivider} /> : null}
              <div className={styles.fabValItem}>
                <span className={`${styles.fabNum} ${warning ? styles.fabNumWarn : ''}`}>{value}</span>
                <span className={styles.fabLbl}>{label}</span>
              </div>
            </React.Fragment>
          ))}
        </div>
      </button>
    );
  }

  return (
    <div ref={panelRef} className={styles.ltSummaryFabExpanded} role="region" aria-label="Laytime summary">
      <div className={styles.ltSummaryHead}>
        <div className={`${styles.sectionIco} ${styles.sectionIcoNavy}`}><Icon name="summary" /></div>
        <div>
          <div className={styles.ltSummaryHeadTitle}>Summary</div>
          <div className={styles.ltSummaryHeadSub}>
            {historical ? 'Stored values, not recalculated. ' : ''}
            {draft.calcError || (unavailable ? 'Calculations unavailable. Correct the highlighted fields.' : 'Laytime calculation results')}
          </div>
        </div>
        <Button className={styles.fabCloseBtn} icon="chevron-down" iconOnly onClick={onClose} ariaLabel="Minimize summary" />
      </div>
      <div className={styles.ltSummaryBody}>
        <div className={styles.ltSumGrid}>
          {summaryMetrics.map((metric) => {
            const { key } = metric;
            const isAllowance = key === 'laytimeAllowed';
            const editable = metric.editable && !(isDry && isAllowance) && !historical;
            const value = isAllowance ? allowanceDisplay : computed(key);
            return (
              <SummaryMetric
                key={key}
                metric={{ ...metric, editable }}
                value={editable ? draft[key] ?? '' : value}
                unit={unit}
                disabled={locked}
                onChange={(next) => onPatchDraft({ [key]: next }, { recompute: true })}
              />
            );
          })}
        </div>
        <div className={`${styles.ltSumGrid} ${styles.ltSumFinalGrid}`}>
          {finalMetrics.map((metric) => {
            const { key, calcKey } = metric;
            const stored = draft[key] ?? '';
            // Legacy stores a cleared override as 0.00; show it blank so the calculated amount reads through.
            const value = stored === '0.00' ? '' : stored;
            const despatchOff = key === 'ttlDespatchManual' && detention;
            return (
              <SummaryMetric
                key={key}
                metric={{ ...metric, editable: true, placeholder: calculatedAmount(calcKey) || '0.00' }}
                value={value}
                disabled={locked || despatchOff}
                onChange={(next) => {
                  if (AMOUNT_TYPING.test(next)) onPatchDraft({ [key]: next });
                }}
                onBlur={() => commitFinalAmount(metric)}
              />
            );
          })}
        </div>
        <hr className={styles.ltApprovalDivider} />
        <div className={styles.ltApprovalHead}>
          <div className={`${styles.sectionIco} ${styles.sectionIcoNavy}`}><Icon name="approver" /></div>
          <span className={styles.ltApprovalTitle}>Assign an Approver</span>
        </div>
        <div data-field="approvers">
          <CountryMultiSelect
            id="approvers"
            ariaLabel="Assign an Approver"
            options={selectableApprovers}
            value={selectedApprovers}
            onChange={setApprovers}
            disabled={locked}
            placeholder="Search"
            searchPlaceholder="Search approvers"
            variant="card"
            chipTone="cargo"
          />
        </div>
        {!locked ? (
          <div className={styles.ltActionBtns}>
            <Button
              type="button"
              variant="submit"
              label="Send for Approval"
              onClick={onSendForApproval}
              disabled={saving || unitUnknown}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
