import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { appPath } from '@bainbridge/shared-routing';
import {
  CardSelect,
  HeaderFilterControls,
  LoadingOverlay,
  PageHeaderSearch,
} from '@bainbridge/shared-ui';
import PageHeaderActions from '../PageHeaderActions.jsx';
import { usePageHeaderHeading } from '../PageHeaderContext.jsx';
import ScrollableTable from '../sopf/ScrollableTable.jsx';
import { reportAppPath } from '../../../constants/reportsMenu.js';
import { fetchReport, fetchReportFilterOptions } from '../../../services/reports.js';
import { agingAmountText, agingBucket, vendorOptionLabel } from './agingReport.js';
import { downloadReportExcel, downloadReportPdf, emailReportAttachment } from './reportExports.js';
import reportStyles from './ReportPages.module.css';
import styles from './AgingReportPage.module.css';

const PAGE_SIZE = 10;

// getDaysSection
const DAYS_OPTIONS = [
  { id: '1', name: 'All' },
  { id: '2', name: 'less than 30 days' },
  { id: '3', name: '31-60 days' },
  { id: '4', name: '61-90 days' },
  { id: '5', name: 'above 90 days' },
];

// getBusinessTypeList1 (Legacy has no "All"; kept as the modern default)
const BIZ_OPTIONS = [
  { id: 'all', name: 'All Business Types' },
  { id: '1', name: 'Gas' },
  { id: '2', name: 'Tanker' },
  { id: '3', name: 'Dry Cargo' },
];

// getCOASpotList (payables) / getCOASpotTCList (receivables)
const CONTRACT_OPTIONS = {
  payables: [
    { id: '1', name: 'SPOT' },
    { id: '2', name: 'COA' },
  ],
  receivables: [
    { id: '1', name: 'SPOT' },
    { id: '2', name: 'COA' },
    { id: '3', name: 'TC' },
  ],
};

const CHIP_CLASS = {
  spot: styles.typeChipSpot,
  tc: styles.typeChipTc,
  coa: styles.typeChipCoa,
};

const ACCENT = {
  spot: '#f4652c',
  tc: '#14919b',
  coa: '#6c47ff',
  other: '#5b6472',
};

const AMOUNT_KEYS = new Set(['amountInvoiced', 'amountPaid', 'amountReceived', 'difference']);

/** aging_payable.php / aging_receivables.php table headers after Sr. No. and Vendor/Client. */
function getColumnDefs(mode) {
  if (mode === 'receivables') {
    return [
      { key: 'spotCoaTc', label: 'Spot/COA/TC' },
      { key: 'nomId', label: 'Nom Id/Voyage No.' },
      { key: 'vesselName', label: 'Vessel' },
      { key: 'cpDate', label: 'CP Date' },
      { key: 'invoiceType', label: 'Invoice Type' },
      { key: 'invoiceNo', label: 'Invoice No.' },
      { key: 'invoiceDate', label: 'Invoice Date' },
      { key: 'amountInvoiced', label: 'Amount Invoiced' },
      { key: 'amountReceived', label: 'Amount Received' },
      { key: 'difference', label: 'Difference' },
      { key: 'delayDays', label: 'Delay (Days)' },
      { key: 'openClosed', label: 'Open/Closed' },
    ];
  }
  return [
    { key: 'coaSpot', label: 'COA/Spot' },
    { key: 'nomId', label: 'Nom Id/Voyage No.' },
    { key: 'vesselName', label: 'Vessel' },
    { key: 'cpDate', label: 'CP Date' },
    { key: 'costType', label: 'Cost Type' },
    { key: 'paymentNo', label: 'Payment No.' },
    { key: 'invoiceDate', label: 'Invoice Date' },
    { key: 'paymentDate', label: 'Payment Date' },
    { key: 'amountInvoiced', label: 'Amount Invoiced' },
    { key: 'amountPaid', label: 'Amount Paid' },
    { key: 'difference', label: 'Difference' },
    { key: 'delayDays', label: 'Delay (Days)' },
  ];
}

function defaultColumnState(columnDefs) {
  return Object.fromEntries(columnDefs.map((col) => [col.key, true]));
}

function contractKey(label) {
  const key = String(label || '').toLowerCase();
  return ACCENT[key] ? key : 'other';
}

function bucketClass(bucket) {
  if (bucket === '0-30') return styles.bucketB0;
  if (bucket === '31-60') return styles.bucketB1;
  if (bucket === '61-90') return styles.bucketB2;
  return styles.bucketB3;
}

/** Text shown in a cell and written to the Excel / PDF export. */
function cellText(key, row) {
  if (AMOUNT_KEYS.has(key)) return agingAmountText(row[key], row.currency);
  return row[key] == null ? '' : String(row[key]);
}

function IconChevronLeft() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M15 6l-6 6 6 6" />
    </svg>
  );
}

function IconChevronRight() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

function CrossNavLink({ to, label }) {
  return (
    <Link to={appPath(to)} className={styles.crossNavBtn}>
      {label}
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M5 12h13" />
        <path d="M13 6l6 6-6 6" />
      </svg>
    </Link>
  );
}

function renderCell(key, row) {
  switch (key) {
    case 'coaSpot':
    case 'spotCoaTc': {
      const type = contractKey(row[key]);
      return (
        <span className={`${styles.typeChip} ${CHIP_CLASS[type] || styles.typeChipRelet}`}>
          {String(row[key] || '').toUpperCase()}
        </span>
      );
    }
    case 'difference': {
      const text = cellText(key, row);
      return <span className={Number(row.difference) > 0 ? styles.netNeg : undefined}>{text}</span>;
    }
    case 'delayDays': {
      const bucket = agingBucket(row.delayDays);
      if (!bucket) return <span className={styles.dash}>—</span>;
      return (
        <span className={`${styles.bucketPill} ${bucketClass(bucket)}`}>
          {row.delayDays}
        </span>
      );
    }
    case 'openClosed':
      return (
        <span className={`${styles.statusPill} ${row.openClosed === 'Open' ? styles.statusOpen : styles.statusClosed}`}>
          {row.openClosed}
        </span>
      );
    default: {
      const text = cellText(key, row);
      return text === '' ? <span className={styles.dash}>—</span> : text;
    }
  }
}

/**
 * Aging Report Payables (options.php id=23) / Receivables (id=24).
 * @param {'receivables' | 'payables'} mode
 */
export default function AgingReportPage({ mode = 'receivables' }) {
  const isAr = mode === 'receivables';
  const columnDefs = useMemo(() => getColumnDefs(mode), [mode]);
  const partyLabel = isAr ? 'Client' : 'Vendor';
  const partyKey = isAr ? 'client' : 'vendor';
  const contractFilterKey = isAr ? 'selSpotCOA' : 'selCOASpot';
  const contractLabel = isAr ? 'Spot/COA/TC' : 'COA/Spot';
  const legacyTitle = isAr ? 'Aging Report (Receivables)' : 'Aging Report (Payable)';
  const emptyMessage = 'SORRY CURRENTLY THERE ARE ZERO(0) RECORDS.';
  const crossNav = isAr
    ? { to: reportAppPath('accounts', 'aging-report-payable'), label: 'Go to Payables' }
    : { to: reportAppPath('accounts', 'aging-report-receivables'), label: 'Go to Receivables' };
  const mutedTitle = isAr ? ' Receivables' : ' Payables';

  const setHeading = usePageHeaderHeading();
  const [search, setSearch] = useState('');
  const [vendorFilter, setVendorFilter] = useState('all');
  const [daysFilter, setDaysFilter] = useState('1');
  const [bizFilter, setBizFilter] = useState('all');
  const [contractFilter, setContractFilter] = useState('1');
  const [vendors, setVendors] = useState([]);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [columnState, setColumnState] = useState(() => defaultColumnState(getColumnDefs(mode)));
  const [exportOpen, setExportOpen] = useState(false);
  const [colPickerOpen, setColPickerOpen] = useState(false);
  const [toast, setToast] = useState('');
  const exportRef = useRef(null);
  const colPickerRef = useRef(null);
  const toastTimer = useRef(null);

  useEffect(() => {
    setColumnState(defaultColumnState(columnDefs));
    setVendorFilter('all');
    setDaysFilter('1');
    setBizFilter('all');
    setContractFilter('1');
    setSearch('');
    setPage(1);
  }, [mode, columnDefs]);

  useEffect(() => {
    setHeading({
      title: (
        <span>
          Aging Report
          <span className={styles.titleMuted}>{mutedTitle}</span>
        </span>
      ),
      stacked: true,
    });
    return () => setHeading(null);
  }, [setHeading, mutedTitle]);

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
    fetchReportFilterOptions()
      .then((meta) => {
        if (!cancelled) setVendors(meta.vendors || []);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || 'Failed to load filters.');
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    fetchReport(isAr ? 'aging-report-receivables' : 'aging-report-payable', {
      selVendor: vendorFilter === 'all' ? '' : vendorFilter,
      selDateType: daysFilter,
      selBType: bizFilter === 'all' ? '' : bizFilter,
      [contractFilterKey]: contractFilter,
    })
      .then((data) => {
        if (!cancelled) setRows(data.records || []);
      })
      .catch((err) => {
        if (cancelled) return;
        setRows([]);
        setError(err.message || 'Failed to load report.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [isAr, vendorFilter, daysFilter, bizFilter, contractFilter, contractFilterKey]);

  const vendorOptions = useMemo(() => [
    { id: 'all', name: '---Select from list---' },
    ...vendors.map((vendor) => ({ id: vendor.id, name: vendorOptionLabel(vendor) })),
  ], [vendors]);

  const visibleColumns = useMemo(
    () => columnDefs.filter((col) => columnState[col.key]),
    [columnDefs, columnState],
  );

  const filteredRows = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return rows;
    return rows.filter((row) => (
      [partyKey, ...columnDefs.map((col) => col.key)]
        .some((key) => cellText(key, row).toLowerCase().includes(query))
    ));
  }, [rows, search, partyKey, columnDefs]);

  useEffect(() => {
    setPage(1);
  }, [search, vendorFilter, daysFilter, bizFilter, contractFilter, mode]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE) || 1);
  const safePage = Math.min(page, totalPages);
  const fromIdx = filteredRows.length ? (safePage - 1) * PAGE_SIZE + 1 : 0;
  const toIdx = Math.min(safePage * PAGE_SIZE, filteredRows.length);
  const pageRows = filteredRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const tableMinWidth = Math.max(760, (visibleColumns.length + 2) * 128);

  const showToast = (msg) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 3200);
  };

  const exportPayload = () => {
    const columns = [
      { key: 'srNo', label: 'Sr. No.' },
      { key: partyKey, label: partyLabel },
      ...visibleColumns.map((col) => ({ key: col.key, label: col.label })),
    ];
    return {
      title: legacyTitle,
      filename: isAr ? 'aging-report-receivables' : 'aging-report-payable',
      columns,
      rows: filteredRows.map((row, index) => Object.fromEntries(columns.map((col) => (
        [col.key, col.key === 'srNo' ? `${index + 1}.` : cellText(col.key, row)]
      )))),
    };
  };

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

  return (
    <>
      <PageHeaderActions deps={[search, vendorFilter, daysFilter, bizFilter, contractFilter, vendorOptions, crossNav.to, crossNav.label]}>
        <div className={styles.headerFiltersRow}>
          <div className={styles.headerFiltersMain}>
            <HeaderFilterControls align="start">
              <PageHeaderSearch
                value={search}
                onChange={setSearch}
                placeholder="Search"
              />
              <CardSelect
                options={vendorOptions}
                value={vendorFilter}
                onChange={setVendorFilter}
                placeholder="Vendor"
                ariaLabel="Vendor"
              />
              <CardSelect
                options={DAYS_OPTIONS}
                value={daysFilter}
                onChange={setDaysFilter}
                placeholder="Days Selection"
                ariaLabel="Days Selection"
              />
              <CardSelect
                options={BIZ_OPTIONS}
                value={bizFilter}
                onChange={setBizFilter}
                placeholder="Business Type"
                ariaLabel="Business Type"
              />
              <CardSelect
                options={CONTRACT_OPTIONS[isAr ? 'receivables' : 'payables']}
                value={contractFilter}
                onChange={setContractFilter}
                placeholder={contractLabel}
                ariaLabel={contractLabel}
              />
            </HeaderFilterControls>
          </div>
          <CrossNavLink to={crossNav.to} label={crossNav.label} />
        </div>
      </PageHeaderActions>

      <div className={`zafira-page ${styles.page}`}>
        {loading ? <LoadingOverlay active label={`Loading ${legacyTitle}…`} /> : null}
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
                  aria-expanded={exportOpen}
                  disabled={!filteredRows.length}
                  onClick={(e) => {
                    e.stopPropagation();
                    setColPickerOpen(false);
                    setExportOpen((v) => !v);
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
                    {[
                      { format: 'Excel', label: 'Generate Excel' },
                      { format: 'PDF', label: 'Generate PDF' },
                      { format: 'Email', label: 'Attach to Email' },
                    ].map((item) => (
                      <button
                        key={item.format}
                        type="button"
                        className={styles.exportMenuItem}
                        onClick={() => handleExport(item.format)}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className={styles.colPicker} ref={colPickerRef}>
                <button
                  type="button"
                  className={styles.footerBtn}
                  aria-expanded={colPickerOpen}
                  onClick={(e) => {
                    e.stopPropagation();
                    setExportOpen(false);
                    setColPickerOpen((v) => !v);
                  }}
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="3" y="4" width="18" height="16" rx="2" />
                    <path d="M9 4v16M15 4v16" />
                  </svg>
                  <span>Columns ({visibleColumns.length + 1})</span>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ width: 11, height: 11 }}>
                    <path d="M6 9l6 6 6-6" />
                  </svg>
                </button>
                {colPickerOpen ? (
                  <div className={styles.colPickerMenu}>
                    <div className={styles.colPickerMenuTitle}>Choose the fields to show in this report</div>
                    <div className={styles.colPickerListWrap}>
                      {columnDefs.map((col) => (
                        <label key={col.key} className={styles.colPickerItem}>
                          <input
                            type="checkbox"
                            checked={!!columnState[col.key]}
                            onChange={(e) => {
                              setColumnState((prev) => ({ ...prev, [col.key]: e.target.checked }));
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
                        onClick={() => setColumnState(defaultColumnState(columnDefs))}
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
            <>Showing {filteredRows.length} record{filteredRows.length === 1 ? '' : 's'}</>
          )}
          footer={(
            <div className={styles.pagerBar}>
              <span>
                {filteredRows.length
                  ? `Showing ${fromIdx}–${toIdx} of ${filteredRows.length} entries`
                  : 'Showing 0 of 0 entries'}
              </span>
              <div className={styles.pager}>
                <button
                  type="button"
                  className={styles.pgArrow}
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  aria-label="Previous page"
                >
                  <IconChevronLeft />
                </button>
                <span className={styles.pgNum}>{safePage}</span>
                <button
                  type="button"
                  className={styles.pgArrow}
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  aria-label="Next page"
                >
                  <IconChevronRight />
                </button>
              </div>
            </div>
          )}
        >
          <table className={styles.grid} style={{ minWidth: tableMinWidth }}>
            <thead>
              <tr>
                <th>Sr. No.</th>
                <th>{partyLabel}</th>
                {visibleColumns.map((col) => (
                  <th key={col.key}>{col.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pageRows.length ? pageRows.map((row, i) => {
                const rowNum = (safePage - 1) * PAGE_SIZE + i + 1;
                const accent = ACCENT[contractKey(isAr ? row.spotCoaTc : row.coaSpot)];
                return (
                  <tr key={row.id ?? rowNum}>
                    <td className={styles.accentCell} style={{ borderLeftColor: accent }}>
                      {rowNum}.
                    </td>
                    <td>
                      <div className={styles.partyCell}>
                        <span className={styles.cellId}>
                          <span className={styles.trunc} title={row[partyKey]}>{row[partyKey] || '—'}</span>
                        </span>
                      </div>
                    </td>
                    {visibleColumns.map((col) => (
                      <td
                        key={col.key}
                        className={AMOUNT_KEYS.has(col.key) || col.key === 'delayDays' ? styles.cellNum : undefined}
                      >
                        {renderCell(col.key, row)}
                      </td>
                    ))}
                  </tr>
                );
              }) : (
                <tr className={styles.emptyRow}>
                  <td colSpan={visibleColumns.length + 2}>{loading ? 'Loading…' : emptyMessage}</td>
                </tr>
              )}
            </tbody>
          </table>
        </ScrollableTable>
      </div>

      {toast ? (
        <div className={`${styles.toast} ${styles.toastShow}`} role="status">
          {toast}
        </div>
      ) : null}
    </>
  );
}
