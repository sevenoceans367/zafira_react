import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CardSelect, HeaderFilterControls, LoadingOverlay, PageHeaderSearch } from '@bainbridge/shared-ui';
import PageHeaderActions from '../PageHeaderActions.jsx';
import { usePageHeaderHeading } from '../PageHeaderContext.jsx';
import ScrollableTable from '../sopf/ScrollableTable.jsx';
import { fetchReport } from '../../../services/reports.js';
import {
  ACCENT,
  CHIP_LABEL,
  DAILY_POSITION_SECTIONS,
  etaLabel,
  fullLineText,
} from './dailyPositions.js';
import { downloadReportExcel, downloadReportPdf, emailReportAttachment } from './reportExports.js';
import reportStyles from './ReportPages.module.css';
import styles from './DailyPositionReportPage.module.css';

const REPORT_ID = 'daily-position-report';

// daily_position_report.php filters: Business Type + VC / COA
const VOYAGE_TYPE_OPTIONS = [
  { id: 'VC', name: 'VC' },
  { id: 'COA', name: 'COA' },
];

const BIZ_OPTIONS = [
  { id: 'all', name: 'All Business Types' },
  { id: '2', name: 'Tankers' },
  { id: '3', name: 'Dry' },
  { id: '1', name: 'Gas' },
];

// options.php getDailyPositionReport columns after S. No. / Vessel / Nom ID/Voyage ID
const COLUMN_DEFS = [
  { key: 'operator', label: 'Operator Name', defaultOn: true },
  { key: 'charterer', label: 'Charterer', defaultOn: true },
  { key: 'shipper', label: 'Shipper', defaultOn: true },
  { key: 'owner', label: 'Owner', defaultOn: true },
  { key: 'port', label: 'Port', defaultOn: true },
  { key: 'eta', label: 'ETA / ARRVD/ETC', defaultOn: true },
  { key: 'cargo', label: 'Cargo', defaultOn: true },
  { key: 'qty', label: 'Qty(MT)', defaultOn: true },
  { key: 'laycan', label: 'Laycan', defaultOn: true },
  { key: 'agent', label: 'Agent', defaultOn: true },
  { key: 'broker', label: 'Broker', defaultOn: true },
  { key: 'demRate', label: 'Dem. Rate(USD/Day)', defaultOn: true },
  { key: 'disPorts', label: 'Dis Port(s)', defaultOn: true },
  { key: 'remarks', label: 'Remarks', defaultOn: true },
];

const SECTION_LABEL = Object.fromEntries(DAILY_POSITION_SECTIONS.map((section) => [section.key, section.label]));

function defaultColumnState() {
  return Object.fromEntries(COLUMN_DEFS.map((col) => [col.key, col.defaultOn]));
}

function formatClock(date) {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  let hours = date.getHours();
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getDate()} ${months[date.getMonth()]} ${date.getFullYear()}, ${hours}:${pad(date.getMinutes())}:${pad(date.getSeconds())} ${ampm}`;
}

function LiveClock() {
  const [clock, setClock] = useState(() => formatClock(new Date()));
  useEffect(() => {
    const timer = setInterval(() => setClock(formatClock(new Date())), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <span className={styles.liveClock}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3.5 2" />
      </svg>
      Positions as of {clock}
    </span>
  );
}

function DirIcon({ towards }) {
  return towards ? (
    <svg className={styles.dirIcon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h13" />
      <path d="M13 6l6 6-6 6" />
    </svg>
  ) : (
    <svg className={styles.dirIcon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 21s7-7.2 7-12a7 7 0 1 0-14 0c0 4.8 7 12 7 12z" />
      <circle cx="12" cy="9" r="2.4" />
    </svg>
  );
}

function Trunc({ text }) {
  if (text == null || text === '') return <span className={styles.dash}>—</span>;
  return <span title={String(text)}>{text}</span>;
}

export default function DailyPositionReportPage() {
  const setHeading = usePageHeaderHeading();
  const [search, setSearch] = useState('');
  const [voyageType, setVoyageType] = useState('VC');
  const [bizFilter, setBizFilter] = useState('all');
  const [columnState, setColumnState] = useState(defaultColumnState);
  const [exportOpen, setExportOpen] = useState(false);
  const [colPickerOpen, setColPickerOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [rows, setRows] = useState([]);
  const [operators, setOperators] = useState([]);
  const [operatorTotal, setOperatorTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const exportRef = useRef(null);
  const colPickerRef = useRef(null);
  const toastTimer = useRef(null);

  useEffect(() => {
    setHeading({
      title: (
        <span className={styles.headerTitleStack}>
          <span className={styles.headerTitleText}>Daily Positions Report</span>
          <LiveClock />
        </span>
      ),
    });
    return () => setHeading(null);
  }, [setHeading]);

  useEffect(() => {
    const onDocClick = (event) => {
      if (exportRef.current && !exportRef.current.contains(event.target)) setExportOpen(false);
      if (colPickerRef.current && !colPickerRef.current.contains(event.target)) setColPickerOpen(false);
    };
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    fetchReport(REPORT_ID, {
      selBType: bizFilter === 'all' ? '' : bizFilter,
      selVoyageType: voyageType,
    })
      .then((data) => {
        if (cancelled) return;
        setRows(data.records || []);
        setOperators(data.operators || []);
        setOperatorTotal(data.operatorTotal || 0);
      })
      .catch((err) => {
        if (cancelled) return;
        setRows([]);
        setOperators([]);
        setOperatorTotal(0);
        setError(err.message || 'Failed to load report.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [voyageType, bizFilter]);

  const visibleColumns = useMemo(
    () => COLUMN_DEFS.filter((col) => columnState[col.key]),
    [columnState],
  );

  const filteredRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return rows;
    return rows.filter((row) => (
      `${row.vesselName} ${row.nomVoyage} ${row.operator} ${row.charterer} ${row.owner} ${row.port} ${row.agent} ${row.broker}`
        .toLowerCase()
        .includes(query)
    ));
  }, [rows, search]);

  const showToast = (msg) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 3200);
  };

  const copyLine = async (row) => {
    const text = fullLineText(row);
    try {
      await navigator.clipboard?.writeText(text);
    } catch {
      // toast still confirms
    }
    showToast(`Full line copied for ${row.vesselName} (${row.nomVoyage}) — paste into email or Teams.`);
  };

  const exportPayload = () => ({
    title: `Daily Position Report - ${voyageType}`,
    filename: `daily-position-report-${voyageType.toLowerCase()}`,
    columns: [
      { key: 'section', label: 'Position' },
      { key: 'srNo', label: 'S. No.' },
      { key: 'vesselName', label: 'Vessel' },
      { key: 'nomVoyage', label: 'Nom ID/Voyage ID' },
      ...visibleColumns.map((col) => ({ key: col.key, label: col.label })),
    ],
    rows: filteredRows.map((row) => ({ ...row, section: SECTION_LABEL[row.status] || '' })),
  });

  const handleExport = async (format) => {
    setExportOpen(false);
    const payload = exportPayload();
    try {
      if (format === 'Excel') downloadReportExcel(payload.filename, payload.columns, payload.rows);
      else if (format === 'PDF') await downloadReportPdf(payload);
      else await emailReportAttachment(payload);
    } catch (err) {
      showToast(err.message || 'Export failed.');
    }
  };

  const renderCell = (key, row) => {
    if (['operator', 'charterer', 'shipper', 'owner', 'cargo', 'agent', 'broker', 'disPorts', 'remarks'].includes(key)) {
      return <Trunc text={row[key]} />;
    }
    return row[key] == null || row[key] === '' ? <span className={styles.dash}>—</span> : row[key];
  };

  const tableMinWidth = Math.max(960, (visibleColumns.length + 3) * 120);

  return (
    <>
      <PageHeaderActions deps={[search, voyageType, bizFilter]}>
        <HeaderFilterControls align="end">
          <div className={styles.headerFiltersRow}>
            <PageHeaderSearch
              value={search}
              onChange={setSearch}
              placeholder="Search"
            />
            <CardSelect
              options={BIZ_OPTIONS}
              value={bizFilter}
              onChange={setBizFilter}
              placeholder="All Business Types"
              ariaLabel="Business type"
            />
            <CardSelect
              options={VOYAGE_TYPE_OPTIONS}
              value={voyageType}
              onChange={setVoyageType}
              placeholder="VC"
              ariaLabel="Voyage type"
            />
          </div>
        </HeaderFilterControls>
      </PageHeaderActions>

      <div className={`zafira-page ${styles.page}`}>
        {loading ? <LoadingOverlay active label="Loading Daily Positions Report…" /> : null}
        {error ? <div className={reportStyles.error}>{error}</div> : null}
        <ScrollableTable
          toolbarStart={(
            <>
              <div className={styles.exportMenu} ref={exportRef}>
                <button
                  type="button"
                  className={styles.iconOnlyBtn}
                  title="Export this report"
                  aria-label="Export this report"
                  disabled={!filteredRows.length}
                  onClick={(event) => {
                    event.stopPropagation();
                    setColPickerOpen(false);
                    setExportOpen((open) => !open);
                  }}
                >
                  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                    <circle cx="12" cy="5" r="1.9" />
                    <circle cx="12" cy="12" r="1.9" />
                    <circle cx="12" cy="19" r="1.9" />
                  </svg>
                </button>
                {exportOpen ? (
                  <div className={styles.exportMenuList}>
                    <div className={styles.exportMenuTitle}>Export this report</div>
                    {['Excel', 'PDF', 'Email'].map((format) => (
                      <button
                        key={format}
                        type="button"
                        className={styles.exportMenuItem}
                        onClick={() => handleExport(format)}
                      >
                        {format === 'Email' ? 'Attach to Email' : `Download as ${format}`}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
              <div className={styles.colPicker} ref={colPickerRef}>
                <button
                  type="button"
                  className={styles.footerBtn}
                  onClick={(event) => {
                    event.stopPropagation();
                    setExportOpen(false);
                    setColPickerOpen((open) => !open);
                  }}
                >
                  Columns ({visibleColumns.length + 2})
                </button>
                {colPickerOpen ? (
                  <div className={styles.colPickerMenu}>
                    <div className={styles.colPickerMenuTitle}>Choose the fields to show in this report</div>
                    <div className={styles.colPickerListWrap}>
                      {COLUMN_DEFS.map((col) => (
                        <label key={col.key} className={styles.colPickerItem}>
                          <input
                            type="checkbox"
                            checked={!!columnState[col.key]}
                            onChange={(event) => {
                              setColumnState((prev) => ({ ...prev, [col.key]: event.target.checked }));
                            }}
                          />
                          {col.label}
                        </label>
                      ))}
                    </div>
                    <div className={styles.colPickerMenuFooter}>
                      <button
                        type="button"
                        className={styles.colPickerReset}
                        onClick={() => setColumnState(defaultColumnState())}
                      >
                        Reset to default
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            </>
          )}
          toolbarRight={(
            <span>Showing {filteredRows.length} of {rows.length} positions</span>
          )}
        >
          <div className={styles.sections}>
            {DAILY_POSITION_SECTIONS.map((section) => {
              const sectionRows = filteredRows.filter((row) => row.status === section.key);
              return (
                <section key={section.key} className={styles.section} style={{ minWidth: tableMinWidth }}>
                  <div className={styles.sectionHead}>
                    <span className={styles.sectionLabel}>
                      <DirIcon towards={section.towards} />
                      {section.label}
                    </span>
                    <span className={styles.count}>{sectionRows.length}</span>
                  </div>
                  <table className={styles.grid} style={{ minWidth: tableMinWidth }}>
                    <thead>
                      <tr>
                        <th className={styles.colCopy} aria-label="Copy" />
                        <th className={styles.colIndex}>S. No.</th>
                        <th className={styles.colVessel}>Vessel / Nom ID/Voyage ID</th>
                        {visibleColumns.map((col) => (
                          <th key={col.key}>{col.key === 'eta' ? etaLabel(section.key) : col.label}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {sectionRows.length ? sectionRows.map((row) => (
                        <tr key={row.id}>
                          <td className={styles.colCopy}>
                            <button
                              type="button"
                              className={styles.iconOnlyBtn}
                              title="Copy full line for email/Teams"
                              onClick={() => copyLine(row)}
                            >
                              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <rect x="9" y="9" width="13" height="13" rx="2" />
                                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                              </svg>
                            </button>
                          </td>
                          <td className={styles.accentCell} style={{ borderLeftColor: ACCENT[row.contractType] || ACCENT.relet }}>
                            {row.srNo}
                          </td>
                          <td>
                            <div className={styles.identity}>
                              <span className={styles.cellId}>{row.vesselName || '—'}</span>
                              <span className={styles.dash}>{row.nomVoyage}</span>
                              <span className={`${styles.typeChip} ${styles[`chip_${row.contractType}`] || ''}`}>
                                {CHIP_LABEL[row.contractType] || row.contractType}
                              </span>
                            </div>
                          </td>
                          {visibleColumns.map((col) => (
                            <td key={col.key} className={['eta', 'qty', 'laycan', 'demRate'].includes(col.key) ? styles.cellNum : undefined}>
                              {renderCell(col.key, row)}
                            </td>
                          ))}
                        </tr>
                      )) : (
                        <tr>
                          <td className={styles.empty} colSpan={visibleColumns.length + 3}>
                            {loading ? 'Loading…' : 'No positions in this stage match the current filters.'}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </section>
              );
            })}
            <section className={styles.section}>
              <div className={styles.sectionHead}>
                <span className={styles.sectionLabel}>No. of Vessels per Operator</span>
                <span className={styles.count}>{operatorTotal}</span>
              </div>
              <table className={styles.grid}>
                <thead>
                  <tr>
                    <th>Operator</th>
                    <th>No. Of Vessels</th>
                  </tr>
                </thead>
                <tbody>
                  {operators.map((op) => (
                    <tr key={op.id}>
                      <td><Trunc text={op.name} /></td>
                      <td className={styles.cellNum}>{op.count}</td>
                    </tr>
                  ))}
                  <tr>
                    <td><strong>Total</strong></td>
                    <td className={styles.cellNum}><strong>{operatorTotal}</strong></td>
                  </tr>
                </tbody>
              </table>
            </section>
          </div>
        </ScrollableTable>
      </div>

      {toast ? <div className={styles.toast} role="status">{toast}</div> : null}
    </>
  );
}
