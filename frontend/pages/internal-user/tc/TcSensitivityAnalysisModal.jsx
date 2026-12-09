import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DmyDateInput, useAlert, useConfirm } from '@bainbridge/shared-ui';
import {
  fetchPeriodTcInDetails,
  fetchTcEstimate,
  fetchTcLookups,
  saveTcCalculation,
  sendTcEstimatesToOps,
  updateTcEstimate,
} from '../../../services/tcEstimates.js';
import {
  applyPeriodTcIn,
  hasSavedTcInHires,
  saveTcRecapEdit,
  settleTcRecapFormWithLookups,
  tcRecapFormFromDetail,
} from './tcRecapModel.js';
import { validateTcRecapForm } from './tcRecapValidation.js';
import { formatVoyageEstimateLabel } from '../sopf/estimateVoyage.js';
import {
  TC_IN_FIELDS,
  TC_OUT_FIELDS,
  applySensitivityEdits,
  editKey,
  formatNumberField,
  sensitivityColumnView,
} from './tcSensitivity.js';
import styles from '../sopf/SensitivityAnalysisModal.module.css';
import tcStyles from './TcSensitivityAnalysisModal.module.css';

const SAVE_DELAY_MS = 700;
const API = { updateTcEstimate, fetchTcEstimate, saveTcCalculation };

function money(value, digits = 2) {
  const n = Number(value);
  return (Number.isFinite(n) ? n : 0).toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/** Card pill amount: -$126,327, as a negative P&L reads. */
function signedDollars(value) {
  const n = Number(value) || 0;
  return `${n < 0 ? '-' : ''}$${money(Math.abs(n), 0)}`;
}

function contractLabel(contractType) {
  return contractType === 'tcinout' ? 'TC In/TC Out' : 'TC Out';
}

/** The TC Recap form for one estimate, loaded and settled as the TC Recap Edit screen does. */
async function loadRecapForm(tcOutId, lookups) {
  const detail = await fetchTcEstimate(tcOutId);
  let form = tcRecapFormFromDetail(detail);
  if (detail?.periodId && !hasSavedTcInHires(detail.tcInExpenses)) {
    try {
      const periodTcIn = await fetchPeriodTcInDetails(detail.periodId);
      if (periodTcIn) form = { ...form, tcInExpenses: applyPeriodTcIn(form.tcInExpenses, periodTcIn) };
    } catch {
      // Keep fixture-seeded TC In if period lookup fails (as the TC Recap does).
    }
  }
  return {
    form: settleTcRecapFormWithLookups(form, lookups),
    loadedContractType: detail.contractType || 'tcout',
  };
}

function FieldStatus({ status }) {
  if (status !== 'saving' && status !== 'saved') return null;
  return (
    <span className={`${styles.fieldStatus} ${status === 'saved' ? styles.fieldStatusSaved : styles.fieldStatusSaving}`}>
      {status === 'saved' ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M20 6L9 17l-5-5" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden>
          <path d="M21 12a9 9 0 1 1-9-9" />
        </svg>
      )}
    </span>
  );
}

function FieldInput({ field, value, locked, status, onChange, ariaLabel }) {
  const [editing, setEditing] = useState(false);
  const raw = value == null ? '' : String(value);
  const display = field.kind === 'number' && !editing ? formatNumberField(raw) : raw;
  if (field.kind === 'datetime') {
    return (
      <span className={`${styles.inputWrap} ${tcStyles.dateWrap}`}>
        <DmyDateInput
          className={`${styles.input} ${tcStyles.dateInput} ${locked ? styles.inputLocked : ''}`.trim()}
          value={display}
          onChange={(next) => onChange(next || '')}
          enableTime
          disabled={locked}
          placeholder="DD-MM-YYYY HH:MM"
          aria-label={ariaLabel}
        />
        <FieldStatus status={status} />
      </span>
    );
  }
  return (
    <span className={styles.inputWrap}>
      <input
        className={`${styles.input} ${field.kind === 'text' ? tcStyles.textInput : ''} ${locked ? styles.inputLocked : ''}`.trim()}
        value={display}
        placeholder="—"
        inputMode={field.kind === 'number' ? 'decimal' : undefined}
        disabled={locked}
        aria-label={ariaLabel}
        onFocus={() => setEditing(true)}
        onBlur={() => setEditing(false)}
        onChange={(event) => onChange(event.target.value)}
      />
      <FieldStatus status={status} />
    </span>
  );
}

function SectionLabel({ children }) {
  return (
    <p className={styles.sectionLabel}>
      <span className={styles.dot} />
      {children}
    </p>
  );
}

function Row({ label, columns, variant = '', className = '', render }) {
  return (
    <div className={[styles.row, variant ? styles[variant] : '', className].filter(Boolean).join(' ')}>
      <div className={styles.labelCell}>{label}</div>
      {columns.map((column) => (
        <div key={column.id} className={`${styles.colCell} ${column.sent ? styles.colLocked : ''}`.trim()}>
          {render(column)}
        </div>
      ))}
    </div>
  );
}

/** "Hire In Expense" sub-heading: a tinted band across the whole row, so the 8 rows below read as one group. */
function GroupHeader({ label }) {
  return (
    <div className={tcStyles.groupBand}>
      <span className={tcStyles.groupBandLabel}>{label}</span>
    </div>
  );
}

/**
 * TC Business Sensitivity Analysis (SOPF v5.0 mockup "TC > Sensitivity Analysis"). Compares 2-5 TC estimates of
 * any contract type side by side. Each edit is saved straight to its estimate through the TC Recap Save.
 *
 * selections: [{ tcOutId, vesselName, tcNo, canSendToOps }] from the TC Business list.
 */
export default function TcSensitivityAnalysisModal({ open, selections = [], onClose, onSent }) {
  const alert = useAlert();
  const confirm = useConfirm();
  const [columns, setColumns] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [fieldStatus, setFieldStatus] = useState({});
  const [sending, setSending] = useState(false);
  const columnsRef = useRef([]);
  const lookupsRef = useRef(null);
  const saveTimers = useRef({});
  const saveChains = useRef({});
  const pendingStatus = useRef({});

  columnsRef.current = columns;

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setColumns([]);
    setSelectedIndex(0);
    setFieldStatus({});
    setLoading(true);
    (async () => {
      try {
        const lookups = await fetchTcLookups();
        lookupsRef.current = lookups;
        const loaded = await Promise.all(selections.slice(0, 5).map(async (row) => {
          const { form, loadedContractType } = await loadRecapForm(row.tcOutId, lookups);
          return {
            id: String(row.tcOutId),
            vesselName: row.vesselName || form.vesselName || '',
            tcNo: row.tcNo || form.tcNo || '',
            estimateNo: form.estimateNo,
            canSendToOps: row.canSendToOps !== false,
            baseForm: form,
            loadedContractType,
            edits: {},
            error: '',
            sent: false,
          };
        }));
        if (!cancelled) setColumns(loaded);
      } catch (error) {
        if (!cancelled) {
          await alert({ title: 'Error', message: error.message || 'Failed to load sensitivity analysis.', confirmLabel: 'OK' });
          onClose?.();
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load once per open
  }, [open]);

  useEffect(() => () => {
    Object.values(saveTimers.current).forEach((timer) => clearTimeout(timer));
  }, []);

  const views = useMemo(() => {
    const map = {};
    for (const column of columns) {
      const form = applySensitivityEdits(column.baseForm, column.edits);
      map[column.id] = { form, view: sensitivityColumnView(form) };
    }
    return map;
  }, [columns]);

  const patchColumn = (id, patch) => {
    setColumns((current) => current.map((column) => (
      column.id === id ? { ...column, ...(typeof patch === 'function' ? patch(column) : patch) } : column
    )));
  };

  const setStatus = (keys, status) => {
    setFieldStatus((current) => {
      const next = { ...current };
      keys.forEach((key) => {
        if (status) next[key] = status;
        else delete next[key];
      });
      return next;
    });
  };

  /** Save the column's current form (base + edits) through the TC Recap Save; saves of one column run in order. */
  const saveColumn = (id) => {
    const run = async () => {
      const column = columnsRef.current.find((item) => item.id === id);
      if (!column || column.sent) return;
      const statusKeys = Object.keys(pendingStatus.current[id] || {});
      pendingStatus.current[id] = {};
      const form = applySensitivityEdits(column.baseForm, column.edits);
      const invalid = validateTcRecapForm(form);
      if (invalid) {
        setStatus(statusKeys, '');
        patchColumn(id, { error: `Not saved: ${invalid.message}` });
        return;
      }
      try {
        await saveTcRecapEdit(id, form, { baseContractType: column.loadedContractType, api: API });
        // Re-read what was saved; the edits are absolute values, so re-applying them is safe.
        const { form: fresh, loadedContractType } = await loadRecapForm(id, lookupsRef.current);
        patchColumn(id, { baseForm: fresh, loadedContractType, error: '' });
        setStatus(statusKeys, 'saved');
      } catch (error) {
        setStatus(statusKeys, '');
        patchColumn(id, { error: `Not saved: ${error.message || 'Failed to save the TC estimate.'}` });
      }
    };
    const chain = (saveChains.current[id] || Promise.resolve()).then(run, run);
    saveChains.current[id] = chain;
    return chain;
  };

  const queueSave = (id, statusKey) => {
    pendingStatus.current[id] = { ...(pendingStatus.current[id] || {}), [statusKey]: true };
    setStatus([statusKey], 'saving');
    clearTimeout(saveTimers.current[id]);
    saveTimers.current[id] = setTimeout(() => {
      delete saveTimers.current[id];
      saveColumn(id);
    }, SAVE_DELAY_MS);
  };

  const flushSaves = async (onlyId = null) => {
    const ids = Object.keys(saveTimers.current).filter((id) => !onlyId || id === onlyId);
    ids.forEach((id) => {
      clearTimeout(saveTimers.current[id]);
      delete saveTimers.current[id];
      saveColumn(id);
    });
    const chains = Object.entries(saveChains.current)
      .filter(([id]) => !onlyId || id === onlyId)
      .map(([, chain]) => chain);
    await Promise.allSettled(chains);
  };

  const handleEdit = (column, side, key, value) => {
    if (column.sent) return;
    const name = editKey(side, key);
    patchColumn(column.id, (current) => ({ edits: { ...current.edits, [name]: value } }));
    queueSave(column.id, `${column.id}:${name}`);
  };

  const handleClose = async () => {
    await flushSaves();
    onClose?.();
  };

  const selectedColumn = columns[selectedIndex] || null;

  const handleSendToOps = async () => {
    const column = selectedColumn;
    if (!column || column.sent || sending) return;
    const ok = await confirm({
      title: 'Send to Operations',
      message: `Are you sure you want to send "${column.vesselName || column.tcNo || 'this TC estimate'}" to TC Ops?`,
      confirmLabel: 'Send to Ops',
      cancelLabel: 'Cancel',
      confirmVariant: 'accent',
    });
    if (!ok) return;
    setSending(true);
    try {
      await flushSaves(column.id);
      const latest = columnsRef.current.find((item) => item.id === column.id);
      if (latest?.error) {
        await alert({ title: 'Error', message: `${latest.error} Fix it before sending to Ops.`, confirmLabel: 'OK' });
        return;
      }
      await sendTcEstimatesToOps([column.id]);
      patchColumn(column.id, { sent: true });
      onSent?.(column.id);
    } catch (error) {
      await alert({ title: 'Error', message: error.message || 'Failed to send TC estimate to Ops.', confirmLabel: 'OK' });
    } finally {
      setSending(false);
    }
  };

  if (!open) return null;

  const colCount = Math.max(columns.length, 1);
  const statusFor = (column, side, key) => fieldStatus[`${column.id}:${editKey(side, key)}`] || '';
  const viewOf = (column) => views[column.id]?.view;

  const renderOut = (field) => (column) => {
    const view = viewOf(column);
    if (!view) return null;
    const locked = column.sent || (field.hire && !view.tcOutHireEditable);
    return (
      <FieldInput
        field={field}
        value={view.revenue[field.key]}
        locked={locked}
        status={statusFor(column, 'out', field.key)}
        ariaLabel={`${field.label} ${column.vesselName}`}
        onChange={(value) => handleEdit(column, 'out', field.key, value)}
      />
    );
  };

  const renderIn = (field) => (column) => {
    const view = viewOf(column);
    if (!view) return null;
    if (!view.hireIn) return <span className={styles.colCellEmpty}>—</span>;
    const locked = column.sent || (field.hire && !view.hireIn.hireEditable);
    return (
      <FieldInput
        field={field}
        value={view.hireIn[field.key]}
        locked={locked}
        status={statusFor(column, 'in', field.key)}
        ariaLabel={`Hire In ${field.label} ${column.vesselName}`}
        onChange={(value) => handleEdit(column, 'in', field.key, value)}
      />
    );
  };

  const amount = (pick) => (column) => {
    const view = viewOf(column);
    if (!view) return null;
    const value = pick(view);
    return value == null ? <span className={styles.colCellEmpty}>—</span> : money(value);
  };

  const outFields = TC_OUT_FIELDS;
  const anyLockedHire = columns.some((column) => {
    const view = viewOf(column);
    return view && (!view.tcOutHireEditable || (view.hireIn && !view.hireIn.hireEditable));
  });

  return (
    <div className={styles.backdrop} role="presentation" onClick={handleClose}>
      <div
        className={`${styles.modal} ${tcStyles.modal}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tc-sensitivity-title"
        style={{ '--cols': colCount }}
        data-cols={colCount}
        onClick={(event) => event.stopPropagation()}
      >
        <div className={styles.chrome}>
          <h2 id="tc-sensitivity-title" className={styles.chromeTitle}>
            <svg className={styles.headerIcon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
              <polyline points="17 6 23 6 23 12" />
            </svg>
            TC Business - Sensitivity Analysis
          </h2>
          <div className={styles.chromeActions}>
            <button type="button" className={`${styles.iconBtn} ${styles.iconBtnClose}`} aria-label="Close" onClick={handleClose}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M5 5l14 14" />
                <path d="M19 5L5 19" />
              </svg>
            </button>
          </div>
        </div>

        <div className={styles.body}>
          {loading ? (
            <p className={styles.loading}>Please wait...</p>
          ) : (
            <div className={styles.doc}>
              <div className={styles.docInner} data-cols={colCount}>
                <div className={styles.overview}>
                  <div className={styles.overviewLabel}>
                    <div className={styles.overviewLabelLeft}>TC Comparison</div>
                    <div className={styles.overviewActions}>
                      <span className={styles.selectedHint}>
                        Selected:
                        {' '}
                        {selectedColumn?.vesselName || '—'}
                      </span>
                      <button
                        type="button"
                        className={styles.sendOpsBtn}
                        onClick={handleSendToOps}
                        disabled={!selectedColumn || selectedColumn.sent || !selectedColumn.canSendToOps || sending}
                        title={selectedColumn && !selectedColumn.canSendToOps ? 'This TC estimate has no revenue yet' : undefined}
                      >
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                          <path d="M5 12h13" />
                          <path d="M13 6l6 6-6 6" />
                        </svg>
                        {selectedColumn?.sent ? 'Sent' : sending ? 'Sending…' : 'Send to Ops'}
                      </button>
                    </div>
                  </div>
                  <div className={styles.overviewBody}>
                    <div className={`${styles.gridRow} ${styles.voyagecard}`}>
                      <div className={styles.labelCell} />
                      {columns.map((column, index) => {
                        const view = viewOf(column);
                        const earnings = view?.tcEarnings ?? 0;
                        const daily = view?.dailyPnl ?? 0;
                        const selected = index === selectedIndex && !column.sent;
                        return (
                          <button
                            key={column.id}
                            type="button"
                            className={[
                              styles.colCell,
                              index % 2 === 0 ? styles.voy0 : styles.voy1,
                              selected ? styles.selected : '',
                              column.sent ? styles.sent : '',
                            ].filter(Boolean).join(' ')}
                            onClick={() => { if (!column.sent) setSelectedIndex(index); }}
                          >
                            <div className={styles.vessel}>{column.vesselName || '—'}</div>
                            <div className={styles.voyEstLine}>
                              {formatVoyageEstimateLabel(column.tcNo, column.estimateNo) || '—'}
                              {' · '}
                              {contractLabel(view?.isTcInOut ? 'tcinout' : 'tcout')}
                            </div>
                            <div className={`${styles.cardMetrics} ${tcStyles.cardMetrics} ${colCount >= 5 ? styles.cardMetricsCompact : ''}`.trim()}>
                              <span className={`${styles.resultsPill} ${tcStyles.pill} ${index % 2 === 0 ? styles.pillVoy0 : styles.pillVoy1}`} title={`TC Earnings $${money(earnings)}`}>
                                <span className={styles.rpLabel}>TC Earnings</span>
                                <span className={`${styles.rpValue} ${earnings >= 0 ? styles.rcPos : styles.rcNeg}`}>{signedDollars(earnings)}</span>
                              </span>
                              <span className={`${styles.resultsPill} ${tcStyles.pill} ${index % 2 === 0 ? styles.pillVoy0 : styles.pillVoy1}`} title={`Daily P&L $${money(daily)}`}>
                                <span className={styles.rpLabel}>Daily P&amp;L</span>
                                <span className={`${styles.rpValue} ${daily >= 0 ? styles.rcPos : styles.rcNeg}`}>{signedDollars(daily)}</span>
                              </span>
                            </div>
                            {column.error ? <div className={tcStyles.cardError}>{column.error}</div> : null}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className={`${styles.section} ${styles.themeNavy}`}>
                  <SectionLabel>Revenue</SectionLabel>
                  {outFields.slice(0, 4).map((field) => (
                    <Row key={field.key} label={field.label} columns={columns} render={renderOut(field)} />
                  ))}
                  <Row
                    label="Days"
                    columns={columns}
                    render={(column) => {
                      const days = viewOf(column)?.revenue.days;
                      return days ? Number(days).toFixed(4) : <span className={styles.colCellEmpty}>—</span>;
                    }}
                  />
                  {outFields.slice(4).map((field) => (
                    <Row key={field.key} label={field.label} columns={columns} render={renderOut(field)} />
                  ))}
                  <Row label="Net Hire" variant="subtotal" columns={columns} render={amount((view) => view.revenue.netHire)} />
                  <Row label="Net Hire/Day" variant="subtotal" columns={columns} render={amount((view) => view.revenue.netHirePerDay)} />
                </div>

                <div className={`${styles.section} ${styles.themeOrange}`}>
                  <SectionLabel>Expenses</SectionLabel>
                  <Row label="TC Out Exp" columns={columns} render={amount((view) => view.tcOutExp)} />
                  <GroupHeader label="Hire In Expense" />
                  {TC_IN_FIELDS.map((field) => (
                    <Row key={field.key} label={field.label} className={tcStyles.groupRow} columns={columns} render={renderIn(field)} />
                  ))}
                  <Row
                    label="Net Hire Exp"
                    variant="subtotal"
                    className={tcStyles.groupRow}
                    columns={columns}
                    render={amount((view) => (view.hireIn ? view.hireIn.netHireExp : null))}
                  />
                </div>

                <div className={`${styles.section} ${styles.themeBlue}`}>
                  <SectionLabel>P&amp;L</SectionLabel>
                  <Row label="TC Earnings" variant="highlight" columns={columns} render={amount((view) => view.tcEarnings)} />
                  <Row label="Daily P&L" variant="highlight" columns={columns} render={amount((view) => view.dailyPnl)} />
                </div>

                {anyLockedHire ? (
                  <p className={tcStyles.note}>
                    Greyed dates and Hire/Day: that estimate has more than one hire period. Edit them in its TC Recap.
                  </p>
                ) : null}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
