import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { CardSelect } from '@bainbridge/shared-ui';
import { appPath } from '@bainbridge/shared-routing';
import { reportAppPath } from '../../../constants/reportsMenu.js';
import { fetchReport } from '../../../services/reports.js';
import {
  ACCENT,
  CHIP_LABEL,
  DAILY_POSITION_STATUS,
  fullLineText,
  toPopupRows,
  uniqueOperators,
} from '../reports/dailyPositions.js';
import styles from './DailyPositionsModal.module.css';

const PAGE_SIZE = 5;
const FULL_REPORT_HREF = appPath(reportAppPath('operations', 'daily-position-report'));

const EXTERNAL_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12h13" />
    <path d="M13 6l6 6-6 6" />
  </svg>
);

const COPY_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="9" y="9" width="13" height="13" rx="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </svg>
);

export default function DailyPositionsModal({ open, onClose }) {
  const [operator, setOperator] = useState('all');
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [toast, setToast] = useState('');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const toastTimer = useRef(null);
  const operatorOptions = useMemo(() => uniqueOperators(rows), [rows]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return undefined;
    setOperator('all');
    setStatus('all');
    setPage(1);
    let cancelled = false;
    setLoading(true);
    setError('');
    // daily_position_report.php lists VC and COA voyages separately; the popup shows both.
    Promise.all(['VC', 'COA'].map((selVoyageType) => fetchReport('daily-position-report', { selVoyageType })))
      .then((results) => {
        if (cancelled) return;
        setRows(toPopupRows(results.flatMap((data) => data.records || [])));
      })
      .catch((err) => {
        if (cancelled) return;
        setRows([]);
        setError(err.message || 'Failed to load Daily Positions.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [open]);

  const filtered = useMemo(() => rows.filter((row) => {
    if (operator !== 'all' && row.operator !== operator) return false;
    if (status !== 'all' && row.status !== status) return false;
    return true;
  }), [rows, operator, status]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const showToast = (msg) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 3200);
  };

  const copyLine = async (row) => {
    try {
      await navigator.clipboard?.writeText(fullLineText(row));
    } catch {
      // toast still confirms
    }
    showToast(`Full line copied for ${row.vesselName} (${row.nomVoyage}) — paste into email or Teams.`);
  };

  if (!open) return null;

  let emptyText = 'No positions match the current filters.';
  if (loading) emptyText = 'Loading Daily Positions…';
  else if (error) emptyText = error;

  return createPortal(
    <>
      <div className={styles.scrim} onClick={onClose} aria-hidden="true" />
      <div
        className={styles.modal}
        role="dialog"
        aria-modal="true"
        aria-label="Daily Positions"
      >
        <div className={styles.head}>
          <div className={styles.title}>Daily Positions</div>
          <div className={styles.headActions}>
            <CardSelect
              options={operatorOptions}
              value={operator}
              onChange={(id) => {
                setOperator(id);
                setPage(1);
              }}
              placeholder="All Operators"
              ariaLabel="Operator"
              align="end"
              tone="muted"
            />
            <CardSelect
              options={DAILY_POSITION_STATUS}
              value={status}
              onChange={(id) => {
                setStatus(id);
                setPage(1);
              }}
              placeholder="All Positions"
              ariaLabel="Position status"
              align="end"
              tone="muted"
            />
            <Link className={styles.viewReport} to={FULL_REPORT_HREF}>
              View Full Report
              {EXTERNAL_ICON}
            </Link>
            <button type="button" className={styles.closeBtn} onClick={onClose} aria-label="Close">
              ✕
            </button>
          </div>
        </div>

        <div className={styles.body}>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th aria-label="Copy" />
                  <th>#</th>
                  <th>Vessel / Voyage</th>
                  <th>Operator</th>
                  <th>Agent</th>
                  <th>Activity Status</th>
                  <th>Position</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.length ? pageRows.map((row, index) => (
                  <tr key={`${row.status}-${row.id}`}>
                    <td>
                      <button
                        type="button"
                        className={styles.copyBtn}
                        title="Copy full line"
                        onClick={() => copyLine(row)}
                      >
                        {COPY_ICON}
                      </button>
                    </td>
                    <td
                      className={styles.accentCell}
                      style={{ borderLeftColor: ACCENT[row.type] || ACCENT.relet }}
                    >
                      {(safePage - 1) * PAGE_SIZE + index + 1}
                    </td>
                    <td>
                      <div className={styles.identity}>
                        <span className={styles.vessel}>{row.vesselName}</span>
                        <span className={styles.muted}>{row.nomVoyage}</span>
                        <span className={`${styles.typeChip} ${styles[`type_${row.type}`] || ''}`}>
                          {CHIP_LABEL[row.type] || String(row.type).toUpperCase()}
                        </span>
                      </div>
                    </td>
                    <td>{row.operator}</td>
                    <td><span title={row.agent}>{row.agent}</span></td>
                    <td>
                      <span className={`${styles.activity} ${styles[`activity_${row.activity}`] || ''}`}>
                        <span className={styles.activityDot} aria-hidden="true" />
                        {row.activityLabel}
                      </span>
                    </td>
                    <td>{row.position}</td>
                  </tr>
                )) : (
                  <tr>
                    <td colSpan={7} className={styles.empty}>
                      {emptyText}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {totalPages > 1 ? (
            <div className={styles.pagination}>
              <button
                type="button"
                className={styles.pageBtn}
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                ←
              </button>
              {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                <button
                  key={p}
                  type="button"
                  className={`${styles.pageBtn}${p === safePage ? ` ${styles.pageBtnActive}` : ''}`}
                  onClick={() => setPage(p)}
                >
                  {p}
                </button>
              ))}
              <button
                type="button"
                className={styles.pageBtn}
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                →
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {toast ? <div className={styles.toast}>{toast}</div> : null}
    </>,
    document.body,
  );
}
