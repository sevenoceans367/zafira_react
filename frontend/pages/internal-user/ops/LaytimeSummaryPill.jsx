import React, { useEffect, useRef } from 'react';
import { Button, TextInput } from '@bainbridge/shared-ui';
import CountryMultiSelect from '../masters/port-cost-type/CountryMultiSelect.jsx';
import { formatNegotiationTotal } from './laytimeNegotiations.js';
import { isBlankOrFiniteNumber } from './laytimeTankerValidation.js';
import { truthyLaytimeFlag } from './laytimeOptions.js';
import styles from './OpsVcLaytimePage.module.css';

const iconPaths = {
  summary: <><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18M9 9v12" /></>,
  clock: <><circle cx="12" cy="12" r="10" /><path d="M12 6v6l4 2" /></>,
  hourglass: <path d="M5 4h14M5 20h14M7 4v2c0 2.5 2 4.5 5 6c-3 1.5-5 3.5-5 6v2M17 4v2c0 2.5-2 4.5-5 6c3 1.5 5 3.5 5 6v2" />,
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

function summaryMetrics(detention, historical) {
  const rateLabel = detention ? 'Detention Rate (USD/day)' : 'Demurrage Rate';
  const timeLabel = detention ? 'Time on Detention' : 'Time to Demm';
  const amountLabel = detention ? 'Detention (USD)' : 'Demm (USD)';
  return [
    { key: 'laytimeAllowed', label: 'Laytime Allowed', icon: 'clock', time: true, editable: true },
    { key: 'actualLaytime', label: 'Actual Laytime', icon: 'hourglass', time: true },
    { key: 'demurrageRate', label: rateLabel, icon: 'warning', tone: 'Red', editable: true },
    { key: 'despatchRate', label: 'Dispatch Rate', icon: 'check', tone: 'Green', editable: true, hidden: detention },
    { key: 'timeToDemurrage', label: timeLabel, icon: 'warning', tone: 'Red', time: true },
    { key: 'timeToDespatch', label: 'Time to Disp', icon: 'check', tone: 'Green', time: true, hidden: detention },
    { key: 'ttlDemurrage', label: amountLabel, icon: 'dollar', tone: 'Red' },
    { key: 'ttlDespatch', label: 'Disp (USD)', icon: 'dollar', tone: 'Green', hidden: detention },
    { key: 'ttlDemurrageManual', label: historical ? 'Stored Manual Demurrage (USD)' : 'Manual Detention (USD)', icon: 'dollar', tone: 'Red', editable: detention, hidden: !detention && !historical },
    { key: 'ttlDespatchManual', label: 'Manual Despatch (USD)', icon: 'dollar', tone: 'Green', editable: detention, hidden: !detention && !historical },
  ];
}

function SummaryMetric({ metric, value, unit, disabled, onChange }) {
  const { key, label, icon, tone, time, editable } = metric;
  const invalid = editable && !isBlankOrFiniteNumber(value);
  const warning = tone === 'Red' && Number(String(value).replaceAll(',', '')) > 0;
  const field = editable ? (
    <TextInput
      id={key}
      className={`${styles.ltSumInp} ${invalid ? styles.cfInpInvalid : ''}`}
      inputMode="decimal"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      disabled={disabled}
      placeholder={time ? undefined : 'USD/day'}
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
  const detention = !historical && truthyLaytimeFlag(draft.detention);
  const metrics = summaryMetrics(detention, historical);
  const hasCarry = Boolean(String(draft.laytimeAllowedExtra ?? '').trim());
  if (!isDry && !locked && !historical && hasCarry) {
    metrics.splice(1, 0, { key: 'pooledAllowance', label: 'Pooled Laytime Allowed', icon: 'clock', time: true });
  }
  const unit = unitShort === 'hrs' ? 'HR' : unitShort === 'days' ? 'DAYS' : '—';
  const computed = (key) => historical ? draft[key] || '—'
    : unavailable || (draft.financialUnknown && key !== 'actualLaytime')
    ? '—' : draft[key] || (key === 'actualLaytime' ? '—' : '0');
  const finalDemurrage = draft.negotiations
    ? formatNegotiationTotal(draft.negotiations.rows).replace(/\.00$/, '')
    : '—';
  const hasFinalDemurrage = finalDemurrage !== '—' && finalDemurrage !== '0';
  const summaryValues = historical ? [['Stored', 'Review']] : [
    ['Allowed', draft.laytimeAllowed || '—'],
    ['Actual', computed('actualLaytime')],
    [detention ? (isDry ? 'Det Days' : 'Det Hrs') : (isDry ? 'Demm Days' : 'Demm Hrs'), computed('timeToDemurrage'), !unavailable && Number(draft.timeToDemurrage) > 0],
    ['Final Demm', finalDemurrage === '—' ? finalDemurrage : `$${finalDemurrage}`, hasFinalDemurrage],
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
          {metrics.filter((metric) => !metric.hidden).map((metric) => {
            const { key } = metric;
            const isAllowance = key === 'laytimeAllowed';
            const editable = metric.editable && !(isDry && isAllowance) && !historical;
            const useOwnAllowance = isAllowance && editable && !locked && Object.hasOwn(draft, 'laytimeAllowedOwn');
            const value = isAllowance || key === 'pooledAllowance' ? draft.laytimeAllowed || '—' : computed(key);
            const inputKey = useOwnAllowance ? 'laytimeAllowedOwn' : key;
            return (
              <SummaryMetric
                key={key}
                metric={{ ...metric, editable, label: useOwnAllowance && hasCarry ? 'This Port’s Laytime Allowed' : metric.label }}
                value={editable ? draft[inputKey] ?? '' : value}
                unit={unit}
                disabled={locked}
                onChange={(value) => onPatchDraft({ [inputKey]: value }, { recompute: true })}
              />
            );
          })}
        </div>
        {draft.negotiations && (
          <div className={styles.ltSumFinalRow}>
            <MetricLabel label="Final Demurrage (USD)" icon="dollar" />
            <div className={`${styles.ltSumComputed} ${styles.ltSumFinalVal} ${hasFinalDemurrage ? styles.ltSumNegative : ''}`}>
              {finalDemurrage}
            </div>
          </div>
        )}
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
