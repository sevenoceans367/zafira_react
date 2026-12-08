/**
 * TC Recap (SOPF Edit TC Recap, TcFixtureFormPage.jsx) layout pieces, copied for the TC Ops worksheet view while the
 * recap screen is being retired. Same markup and TcPages.module.css classes as the recap.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { CardSelect, DmyDateInput } from '@bainbridge/shared-ui';
import styles from './TcPages.module.css';

export function XIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

function SectionIcon({ children }) {
  return children;
}

export const SECTION_ICONS = {
  identifiers: (
    <SectionIcon>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <rect x="3.5" y="5.5" width="17" height="13" rx="2" />
        <circle cx="8.5" cy="11" r="1.8" />
        <path d="M6 16c0-1.7 1.2-2.8 2.5-2.8s2.5 1.1 2.5 2.8" />
        <path d="M13.5 9.5h4M13.5 12.5h4" />
      </svg>
    </SectionIcon>
  ),
  cp: (
    <SectionIcon>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M8 4.5h8v15l-2-1.3-2 1.3-2-1.3-2 1.3z" />
        <path d="M10 8h4M10 11h4M10 14h2.5" />
      </svg>
    </SectionIcon>
  ),
  vessel: (
    <SectionIcon>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M4 16l1.5-6h13L20 16c-1 1.5-3 2.5-8 2.5S5 17.5 4 16z" />
        <path d="M9 10V5h6v5" />
      </svg>
    </SectionIcon>
  ),
  tcDetails: (
    <SectionIcon>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <circle cx="12" cy="12" r="8.5" />
        <path d="M12 7v5l3 2" />
      </svg>
    </SectionIcon>
  ),
  preTc: (
    <SectionIcon>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M4 18h16" />
        <path d="M6 18V9l6-4 6 4v9" />
        <path d="M10 18v-5h4v5" />
      </svg>
    </SectionIcon>
  ),
  expenses: (
    <SectionIcon>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M7 3.5h10v17l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4z" />
        <path d="M9.5 8h5M9.5 11.5h5M9.5 15h3" />
      </svg>
    </SectionIcon>
  ),
  trip: (
    <SectionIcon>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <rect x="3.5" y="4.5" width="17" height="16" rx="2.5" />
        <path d="M3.5 9.5h17" />
        <path d="M8 3v3M16 3v3" />
        <path d="M8 13.5h2M8 17h2M14 13.5h2M14 17h2" />
      </svg>
    </SectionIcon>
  ),
  bunkers: (
    <SectionIcon>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M12 3s6 6.5 6 10.5a6 6 0 0 1-12 0C6 9.5 12 3 12 3z" />
      </svg>
    </SectionIcon>
  ),
  terms: (
    <SectionIcon>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <circle cx="12" cy="12" r="8.5" />
        <path d="M15 9l-2 5-5 2 2-5z" />
      </svg>
    </SectionIcon>
  ),
  docs: (
    <SectionIcon>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M8 12.5V7a4 4 0 0 1 8 0v9a2.5 2.5 0 0 1-5 0V8.5" />
      </svg>
    </SectionIcon>
  ),
};

export function ownerChipClass(value) {
  const v = String(value || '').toLowerCase();
  if (v === 'owner') return `${styles.tableCardSelect} ${styles.chipOwnerWrap}`;
  if (v === 'charterer') return `${styles.tableCardSelect} ${styles.chipChartererWrap}`;
  return styles.tableCardSelect;
}

/** HTML mockup grade chips + stable extras for other bunker_grade_master names. */
const GRADE_CHIP_PALETTE = [
  styles.chipGradeVlsfo,
  styles.chipGradeLsmgo,
  styles.chipGradeHsfo,
  styles.chipGradeHsflo,
  styles.chipGradeScrubber,
  styles.chipGradeAltGreen,
  styles.chipGradeAltOrange,
  styles.chipGradeAltCyan,
];

function hashGradeName(name) {
  const str = String(name || '');
  let hash = 0;
  for (let i = 0; i < str.length; i += 1) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

export function gradeSelectClass(name) {
  const upper = String(name || '').toUpperCase().replace(/\s+/g, '');
  if (!upper) return styles.tableCardSelect;
  if (upper.includes('VLSFO') || upper.includes('VLS')) {
    return `${styles.tableCardSelect} ${styles.chipGradeVlsfo}`;
  }
  if (upper.includes('LSMGO')) {
    return `${styles.tableCardSelect} ${styles.chipGradeLsmgo}`;
  }
  if (upper.includes('MGO') || upper.includes('MDO')) {
    return `${styles.tableCardSelect} ${styles.chipGradeHsflo}`;
  }
  if (upper.includes('SCRUB')) {
    return `${styles.tableCardSelect} ${styles.chipGradeScrubber}`;
  }
  if (upper.includes('HSFLO') || upper.includes('HSF-LO') || upper.includes('HSF_LO')) {
    return `${styles.tableCardSelect} ${styles.chipGradeHsflo}`;
  }
  if (upper.includes('HSFO') || upper.includes('IFO') || upper.includes('HFO')) {
    return `${styles.tableCardSelect} ${styles.chipGradeHsfo}`;
  }
  const chip = GRADE_CHIP_PALETTE[hashGradeName(upper) % GRADE_CHIP_PALETTE.length];
  return `${styles.tableCardSelect} ${chip}`;
}

export const OWNER_CHARTERER_OPTIONS = [
  { id: 'Owner', name: 'Owner' },
  { id: 'Charterer', name: 'Charterer' },
];

/**
 * The 9 Bainbridge chartering teams (getCountyListForChartering, CHARTERING_PIC codes), as the TC lookups list them.
 * The one list for the TC Recap, the TC In popup, the calculate page and the worksheet.
 */
const CHARTERING_TEAM_IDS = new Set(['1', '2', '3', '4', '5', '6', '7', '8', '9']);

export function normalizeCharteringTeam(value) {
  const id = value == null ? '' : String(value).trim();
  if (!id || id === '0' || !CHARTERING_TEAM_IDS.has(id)) return '';
  return id;
}

export function TableCardSelect({
  options = [],
  value,
  onChange,
  placeholder = 'Select',
  disabled = false,
  className = '',
  id,
  ariaLabel,
}) {
  return (
    <div className={(className || styles.tableCardSelect).trim()}>
      <CardSelect
        id={id}
        options={options}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        disabled={disabled}
        align="start"
        ariaLabel={ariaLabel || placeholder}
        tone="muted"
      />
    </div>
  );
}

export function TsecCard({ theme = 'navy', tab, className = '', children }) {
  const themeClass = theme === 'lblue'
    ? styles.tsecLblue
    : theme === 'mustard'
      ? styles.tsecMustard
      : theme === 'tcdLight'
        ? styles.tsecTcdLight
        : theme === 'tcdMid'
          ? styles.tsecTcdMid
          : styles.tsecNavy;
  const tabClass = theme === 'lblue'
    ? styles.tsecTabLblue
    : theme === 'mustard'
      ? styles.tsecTabMustard
      : theme === 'tcdLight'
        ? styles.tsecTabTcdLight
        : theme === 'tcdMid'
          ? styles.tsecTabTcdMid
          : styles.tsecTabNavy;
  return (
    <div className={`${styles.tsecCard} ${themeClass} ${className}`.trim()}>
      <span className={`${styles.tsecTab} ${tabClass}`}>{tab}</span>
      {children}
    </div>
  );
}

const ADDRESS_NOT_FOUND = 'address not found';

export function resolveChartererAddress(lookups, chartererCode) {
  const code = String(chartererCode || '').trim();
  if (!code) return '';
  const match = (lookups?.charterers || []).find((opt) => String(opt.id) === code);
  const address = String(match?.address || '').trim();
  return address || ADDRESS_NOT_FOUND;
}

function ConnectIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

function formatPeriodSubtitle(opt = {}) {
  if (opt.subtitle) return opt.subtitle;
  return [opt.vesselName, opt.chartererName, opt.periodLabel, opt.dateSpan]
    .map((part) => String(part || '').trim())
    .filter(Boolean)
    .join(' · ');
}

export function PeriodConnectSelect({
  options = [],
  value,
  onChange,
  disabled = false,
  placeholder = 'Select',
  charterers = [],
  addHref = '',
}) {
  const [open, setOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [localRows, setLocalRows] = useState([]);
  const [draft, setDraft] = useState({
    ref: '',
    vessel: '',
    charterer: '',
    period: '',
  });
  const [pickedLocalId, setPickedLocalId] = useState('');

  const normalized = useMemo(() => {
    const fromLookups = (options || []).map((opt) => ({
      id: String(opt.id ?? opt.value ?? ''),
      name: opt.name ?? opt.label ?? String(opt.id ?? ''),
      subtitle: formatPeriodSubtitle(opt),
      local: false,
    }));
    return [...fromLookups, ...localRows];
  }, [options, localRows]);

  const valueId = value == null || value === '' ? '' : String(value);
  const selected = normalized.find((opt) => !opt.local && opt.id === valueId);
  const pickedLocal = normalized.find((opt) => opt.local && opt.id === pickedLocalId);
  const label = pickedLocal?.name || selected?.name || placeholder;

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  const closeModal = () => {
    setOpen(false);
    setAddOpen(false);
  };

  const selectRow = (opt) => {
    if (opt.local) {
      setPickedLocalId(opt.id);
      onChange?.('');
    } else {
      setPickedLocalId('');
      onChange?.(opt.id);
    }
    closeModal();
  };

  const clearSelection = () => {
    setPickedLocalId('');
    onChange?.('');
    closeModal();
  };

  const saveNewContract = () => {
    const ref = String(draft.ref || '').trim();
    if (!ref) return;
    const chartererName = (charterers || []).find((c) => String(c.id) === String(draft.charterer))?.name
      || draft.charterer
      || '';
    const subtitle = [draft.vessel, chartererName, draft.period]
      .map((part) => String(part || '').trim())
      .filter(Boolean)
      .join(' · ');
    const id = `local-${Date.now()}`;
    const row = { id, name: ref, subtitle, local: true };
    setLocalRows((prev) => [...prev, row]);
    setDraft({ ref: '', vessel: '', charterer: '', period: '' });
    setAddOpen(false);
    setPickedLocalId(id);
    onChange?.('');
    closeModal();
  };

  const modal = open && typeof document !== 'undefined'
    ? createPortal(
      <div
        className={styles.modalBackdrop}
        role="dialog"
        aria-modal="true"
        aria-labelledby="lpc-modal-title"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) closeModal();
        }}
      >
        <div className={`${styles.modal} ${styles.lpcModal}`}>
          <div className={styles.thdHead}>
            <div className={styles.thdTitleWrap}>
              <div className={styles.thdTitleIco} aria-hidden="true">
                <ConnectIcon />
              </div>
              <div>
                <div id="lpc-modal-title" className={styles.thdTitle}>Link Period Contract</div>
                <div className={styles.thdSubtitle}>
                  Select a period contract from the master system, or add a new one
                </div>
              </div>
            </div>
          </div>

          <div className={styles.lpcBody}>
            <div className={`${styles.lpcList}${normalized.length === 0 ? ` ${styles.lpcListEmpty}` : ''}`.trim()}>
              {normalized.length === 0 ? (
                <div className={styles.lpcEmpty}>No period contracts found.</div>
              ) : normalized.map((opt) => {
                const isSelected = opt.local
                  ? opt.id === pickedLocalId
                  : Boolean(valueId) && opt.id === valueId && !pickedLocalId;
                return (
                  <div key={opt.id || opt.name} className={styles.lpcRow}>
                    <div className={styles.lpcRowMain}>
                      <div className={styles.lpcRowRef}>{opt.name}</div>
                      {opt.subtitle ? <div className={styles.lpcRowSub}>{opt.subtitle}</div> : null}
                    </div>
                    <button
                      type="button"
                      className={`${styles.lpcSelectBtn} ${isSelected ? styles.lpcSelectBtnSelected : ''}`.trim()}
                      onClick={() => selectRow(opt)}
                    >
                      {isSelected ? 'Selected' : 'Select'}
                    </button>
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              className={`${styles.addRowBtn} ${styles.lpcAddToggle}`.trim()}
              onClick={() => setAddOpen((prev) => !prev)}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                <path d="M12 5v14M5 12h14" />
              </svg>
              Add a New Period Contract
            </button>

            {addOpen ? (
              <div className={styles.lpcAddForm}>
                <div className={styles.thdStepSub}>
                  Not linking to an existing contract? Create one here — it&apos;ll appear in the list above and can be selected immediately.
                </div>
                <div className={styles.lpcAddGrid}>
                  <div className={styles.field}>
                    <label htmlFor="lpc-new-ref">Contract Ref.</label>
                    <input
                      id="lpc-new-ref"
                      value={draft.ref}
                      onChange={(e) => setDraft((prev) => ({ ...prev, ref: e.target.value }))}
                      placeholder="e.g. PCTT-2026-021"
                    />
                  </div>
                  <div className={styles.field}>
                    <label htmlFor="lpc-new-vessel">Vessel</label>
                    <input
                      id="lpc-new-vessel"
                      value={draft.vessel}
                      onChange={(e) => setDraft((prev) => ({ ...prev, vessel: e.target.value }))}
                      placeholder="Vessel name"
                    />
                  </div>
                  <div className={styles.field}>
                    <label htmlFor="lpc-new-charterer">Charterer</label>
                    <select
                      id="lpc-new-charterer"
                      value={draft.charterer}
                      onChange={(e) => setDraft((prev) => ({ ...prev, charterer: e.target.value }))}
                    >
                      <option value="">Select</option>
                      {(charterers || []).map((opt) => (
                        <option key={opt.id} value={opt.id}>{opt.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className={styles.field}>
                    <label htmlFor="lpc-new-period">Period</label>
                    <input
                      id="lpc-new-period"
                      value={draft.period}
                      onChange={(e) => setDraft((prev) => ({ ...prev, period: e.target.value }))}
                      placeholder="e.g. 12 mo"
                    />
                  </div>
                </div>
                <div className={styles.lpcAddActions}>
                  <button type="button" className={`${styles.thdApplyBtn} ${styles.lpcAddSave}`.trim()} onClick={saveNewContract}>
                    Save New Contract
                  </button>
                  {addHref ? (
                    <a className={styles.lpcAddFullLink} href={addHref} target="_blank" rel="noopener noreferrer">
                      Open full Period Contract form
                    </a>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>

          <div className={styles.thdFooter}>
            {(valueId || pickedLocalId) ? (
              <button type="button" className={styles.thdCloseBtn} onClick={clearSelection}>
                Clear
              </button>
            ) : null}
            <button type="button" className={styles.thdCloseBtn} onClick={closeModal}>
              Close
            </button>
          </div>
        </div>
      </div>,
      document.body,
    )
    : null;

  return (
    <div className={styles.connectField}>
      <button
        type="button"
        className={styles.connectBtn}
        title="Opens a popup listing master system period contracts"
        aria-label="Link Period Contract"
        aria-expanded={open}
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          setOpen(true);
        }}
      >
        <ConnectIcon />
        <span>{label}</span>
      </button>
      {modal}
    </div>
  );
}

function isVlsfoName(name) {
  const upper = String(name || '').toUpperCase().replace(/\s+/g, '');
  return upper.includes('VLSFO') || (upper.includes('VLS') && !upper.includes('HSFO'));
}

/** VLSFO first in bunker grade dropdowns. */
export function sortBunkersVlsfoFirst(bunkers = []) {
  return [...(bunkers || [])].sort((a, b) => {
    const aRank = isVlsfoName(a.name) ? 0 : 1;
    const bRank = isVlsfoName(b.name) ? 0 : 1;
    if (aRank !== bRank) return aRank - bRank;
    return String(a.name || '').localeCompare(String(b.name || ''));
  });
}

export function Field({ label, children, className = '', id }) {
  return (
    <div className={`${styles.field} ${className}`.trim()} data-estimate-field-wrap={id || undefined}>
      <label htmlFor={id || undefined}>{label}</label>
      {children}
    </div>
  );
}

export function TextInput({
  label,
  value,
  onChange,
  readOnly = false,
  placeholder = '',
  type = 'text',
  className = '',
  id,
}) {
  return (
    <Field label={label} className={className} id={id}>
      <input
        id={id}
        type={type}
        value={value ?? ''}
        onChange={(e) => onChange?.(e.target.value)}
        readOnly={readOnly}
        placeholder={placeholder}
        className={readOnly ? styles.inputReadonly : undefined}
      />
    </Field>
  );
}

export function DateField({ label, value, onChange, enableTime = false, className = '', id, disabled = false }) {
  return (
    <Field label={label} className={className} id={id}>
      <DmyDateInput
        id={id}
        value={value || ''}
        onChange={onChange}
        enableTime={enableTime}
        disabled={disabled}
      />
    </Field>
  );
}
