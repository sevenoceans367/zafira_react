import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, CardSelect, FilterField, GridDownloadMenu, LoadingOverlay, TextInput, useAlert, useConfirm, EditRecapIcon } from '@bainbridge/shared-ui';
import {
  downloadReportExcel,
  downloadReportPdf,
  emailReportAttachment,
} from '../reports/reportExports.js';
import { appPath } from '@bainbridge/shared-routing';
import useDebouncedValue from '../../../hooks/useDebouncedValue.js';
import { useCoaModule } from '../../../hooks/useCoaModule.js';
import { coaBasePath } from '../../../constants/coaModule.js';
import { fetchVcBusinessTypes } from '../../../services/vcDashboard.js';
import {
  BUSINESS_TYPE_KEYS,
  readBusinessType,
  rememberBusinessType,
} from '../../../utils/businessTypeSession.js';
import {
  fetchCargoRelets,
  fetchCoaPostfixPics,
  fetchCoaOpsVoyages,
  moveVoyageToHistory,
  moveVoyageToPostOps,
  updateCoaOpsOperator,
} from '../../../services/coas.js';
import {
  createOpsVcCostSheet,
  fetchOpsVcOperators,
  updateOpsVcCostSheetLayout,
} from '../../../services/opsVc.js';
import SopfPagination from '../sopf/SopfPagination.jsx';
import ScrollableTable from '../sopf/ScrollableTable.jsx';
import OpsVcCompareSheetsModal from '../ops/OpsVcCompareSheetsModal.jsx';
import OpsVcWorksheetStack from '../ops/OpsVcWorksheetStack.jsx';
import { CompareIcon } from '../ops/OpsVcGlanceUi.jsx';
import pageStyles from '../ops/OpsPages.module.css';
import glanceStyles from '../ops/OpsVcInOpsGlancePage.module.css';
import CoaOperatorDialog from '../sopf/CoaOperatorDialog.jsx';
import CoaCardSelect from './CoaCardSelect.jsx';
import CoaListHeaderActions from './CoaListHeaderActions.jsx';
import { coaOpsRowMove, coaOpsYearRange, fetchAllPages } from './coaOpsListModel.js';
import styles from './CoaOpsPage.module.css';

const OPS_TABS = [
  { id: 'ops', label: 'In Ops' },
  { id: 'postops', label: 'Post Ops' },
  { id: 'history', label: 'History' },
];

const TRADE_TYPES = [
  { id: 'spot', label: 'Spot', color: '#e67e22' },
  { id: 'relet', label: 'Cargo Relet', color: '#7c5cff' },
];

function parseTab(value) {
  if (value === 'postops' || value === '2') return 'postops';
  if (value === 'history') return 'history';
  return 'ops';
}

function parseTradeType(value) {
  if (value === 'relet' || value === 'cargo-relet') return 'relet';
  return 'spot';
}

function statusForTab(tab) {
  if (tab === 'postops') return '2';
  if (tab === 'history') return '4';
  return '1';
}

function liveValue(value) {
  if (value == null) return '—';
  const text = String(value).trim();
  return text === '' ? '—' : text;
}

function formatMoney(value) {
  const n = Number(String(value ?? '').replace(/,/g, ''));
  if (!Number.isFinite(n)) return '—';
  if (Math.abs(n) >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (Math.abs(n) >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n.toLocaleString()}`;
}

function yearFromDate(value) {
  const text = String(value || '');
  const match = text.match(/(\d{4})/);
  return match ? Number(match[1]) : null;
}

function TabIcon({ id }) {
  if (id === 'postops') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M8 12.5l2.5 2.5L16 9.5" />
      </svg>
    );
  }
  if (id === 'history') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3.5 2" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 16l1.5-6h13L20 16c-1 1.5-3 2.5-8 2.5S5 17.5 4 16z" />
      <path d="M9 10V5h6v5" />
    </svg>
  );
}

function HighlightIcon({ name }) {
  if (name === 'ops') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="5" r="2" />
        <path d="M12 7v13" />
        <path d="M8 10h8" />
        <path d="M5 14a7 7 0 0 0 14 0" />
      </svg>
    );
  }
  if (name === 'postops') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 12h4l2 7 4-14 2 7h6" />
      </svg>
    );
  }
  if (name === 'history') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M8 12.5l2.5 2.5L16 9.5" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3v18" />
      <path d="M16.5 7.5c0-2-2-3-4.5-3s-4.5 1.2-4.5 3.2c0 4.3 9 2 9 6.3 0 2-2 3.2-4.5 3.2s-4.5-1-4.5-3" />
    </svg>
  );
}

export default function CoaOpsListPage() {
  const confirm = useConfirm();
  const alert = useAlert();
  const { coaPath, module } = useCoaModule();
  const [searchParams, setSearchParams] = useSearchParams();
  const [businessTypes, setBusinessTypes] = useState([]);
  const [businessType, setBusinessType] = useState(() => readBusinessType(searchParams, BUSINESS_TYPE_KEYS.coa));
  const [tradeType, setTradeType] = useState(parseTradeType(searchParams.get('tradeType')));
  const [statusTab, setStatusTab] = useState(parseTab(searchParams.get('tab')));
  const [yearFilter, setYearFilter] = useState(searchParams.get('year') || 'all');
  const [rows, setRows] = useState([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState({ ops: 0, postops: 0, history: 0, revenue: 0 });
  const [searchInput, setSearchInput] = useState(searchParams.get('q') || '');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [canCompareSheets, setCanCompareSheets] = useState(false);
  const [isMgmtUser, setIsMgmtUser] = useState(false);
  const [operators, setOperators] = useState([]);
  const [postfixPics, setPostfixPics] = useState([]);
  const [postOpsPick, setPostOpsPick] = useState({ open: false, row: null, value: '', error: '', busy: false });
  const [compareModal, setCompareModal] = useState({ open: false, comId: '' });
  const [sheetModal, setSheetModal] = useState({ open: false, comId: '', sheetName: '' });
  const [savingSheet, setSavingSheet] = useState(false);
  // Only the newest load / counts request may update state: switching tabs while a slower
  // request is in flight must not let its rows overwrite the new tab's rows.
  const loadSeq = useRef(0);
  const countsSeq = useRef(0);
  const debouncedSearch = useDebouncedValue(searchInput, 300);
  const isRelet = tradeType === 'relet';
  const postOpsDisabled = isRelet;
  const isHistoryTab = statusTab === 'history';

  const updateQuery = useCallback((patch) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(patch).forEach(([key, value]) => {
      if (value == null || value === '' || value === 'all' || (key === 'tab' && value === 'ops') || (key === 'tradeType' && value === 'spot')) {
        next.delete(key);
      } else {
        next.set(key, String(value));
      }
    });
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const yearOptions = useMemo(() => {
    const current = new Date().getFullYear();
    return [
      { id: 'all', name: 'All Years' },
      { id: String(current), name: String(current) },
      { id: String(current - 1), name: String(current - 1) },
      { id: String(current - 2), name: String(current - 2) },
    ];
  }, []);

  const loadCounts = useCallback(async () => {
    const seq = ++countsSeq.current;
    const isLatest = () => seq === countsSeq.current;
    try {
      if (isRelet) {
        const data = await fetchCargoRelets({
          selBType: businessType,
          page: 1,
          pageSize: 200,
          search: debouncedSearch,
        });
        if (!isLatest()) return;
        const all = (data.records ?? []).filter((row) => {
          if (yearFilter === 'all') return true;
          return yearFromDate(row.coaDate) === Number(yearFilter);
        });
        const submitted = all.filter((row) => row.fixed);
        const revenue = submitted.reduce((sum, row) => sum + (Number(String(row.profit ?? '').replace(/,/g, '')) || 0), 0);
        setCounts({
          ops: all.length,
          postops: 0,
          history: 0,
          revenue,
        });
        return;
      }

      // The year filter is sent to the server (CP Date range), so every count is a server total.
      const params = {
        selBType: businessType,
        search: debouncedSearch,
        ...coaOpsYearRange(yearFilter),
      };
      const [inOps, postOps, history] = await Promise.all([
        // Revenue sums every In Ops / Post Ops row, so read all pages.
        fetchAllPages(fetchCoaOpsVoyages, { ...params, status: '1' }),
        fetchAllPages(fetchCoaOpsVoyages, { ...params, status: '2' }),
        // History keeps growing: count from the server total (one row fetched).
        fetchCoaOpsVoyages({ ...params, status: '4', page: 1, pageSize: 1 }),
      ]);
      if (!isLatest()) return;
      const revenue = [...inOps.records, ...postOps.records].reduce(
        (sum, row) => sum + (Number(String(row.profitLoss ?? '').replace(/,/g, '')) || 0),
        0,
      );
      setCounts({
        ops: inOps.recordsTotal,
        postops: postOps.recordsTotal,
        history: Number(history.recordsTotal) || 0,
        revenue,
      });
    } catch {
      // keep previous counts on soft failure
    }
  }, [businessType, debouncedSearch, isRelet, yearFilter]);

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    const isLatest = () => seq === loadSeq.current;
    setLoading(true);
    setError('');
    try {
      const types = await fetchVcBusinessTypes(businessType);
      if (!isLatest()) return;
      setBusinessTypes(types);

      if (isRelet) {
        if (statusTab === 'postops' || statusTab === 'history') {
          setRows([]);
          setTotal(0);
          return;
        }
        const data = await fetchCargoRelets({
          selBType: businessType,
          page: 1,
          pageSize: 200,
          search: debouncedSearch,
        });
        if (!isLatest()) return;
        const filtered = (data.records ?? []).filter((row) => {
          if (yearFilter !== 'all' && yearFromDate(row.coaDate) !== Number(yearFilter)) return false;
          return true;
        });
        const start = (page - 1) * pageSize;
        setTotal(filtered.length);
        setRows(filtered.slice(start, start + pageSize).map((row, index) => ({
          ...row,
          index: start + index + 1,
        })));
        return;
      }

      // Page through the server (as Ops VC In Ops / History do); the year filter is a CP Date range.
      const data = await fetchCoaOpsVoyages({
        selBType: businessType,
        status: statusForTab(statusTab),
        page,
        pageSize,
        search: debouncedSearch,
        ...coaOpsYearRange(yearFilter),
      });
      if (!isLatest()) return;
      setCanCompareSheets(Boolean(data.canCompareSheets));
      setIsMgmtUser(Boolean(data.mgmtUser));
      const start = (page - 1) * pageSize;
      setTotal(Number(data.recordsTotal) || 0);
      setRows((data.records ?? []).map((row, index) => ({
        ...row,
        index: start + index + 1,
      })));
    } catch (err) {
      if (!isLatest()) return;
      setError(err.message || 'Failed to load COA operations.');
      setRows([]);
      setTotal(0);
      setCanCompareSheets(false);
      setIsMgmtUser(false);
    } finally {
      if (isLatest()) setLoading(false);
    }
  }, [
    businessType,
    debouncedSearch,
    isHistoryTab,
    isRelet,
    page,
    pageSize,
    statusTab,
    yearFilter,
  ]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadCounts(); }, [loadCounts]);
  useEffect(() => { setPage(1); }, [debouncedSearch, businessType, statusTab, tradeType, yearFilter, pageSize]);

  useEffect(() => {
    if (postOpsDisabled && statusTab === 'postops') {
      setStatusTab('ops');
      updateQuery({ tab: 'ops' });
    }
  }, [postOpsDisabled, statusTab, updateQuery]);

  // Legacy getUserListForOp(): every internal / management login, loaded once for management users.
  useEffect(() => {
    if (!isMgmtUser || operators.length) return;
    fetchOpsVcOperators()
      .then((list) => setOperators(Array.isArray(list) ? list : []))
      .catch(() => {});
  }, [isMgmtUser, operators.length]);

  const handleOperatorChange = async (row, operatorId) => {
    try {
      await updateCoaOpsOperator(row.comId, operatorId);
      setRows((prev) => prev.map((item) => (
        String(item.comId) === String(row.comId)
          ? {
            ...item,
            operatorId,
            operator: operators.find((opt) => String(opt.id) === String(operatorId))?.name || '',
          }
          : item
      )));
    } catch (err) {
      setError(err.message || 'Failed to update operator.');
    }
  };

  const sendPostOpsWithPic = async () => {
    const { row, value } = postOpsPick;
    if (!value) {
      setPostOpsPick((prev) => ({ ...prev, error: 'Please select a Postfix PIC before proceeding.' }));
      return;
    }
    setPostOpsPick((prev) => ({ ...prev, busy: true, error: '' }));
    try {
      await moveVoyageToPostOps(row.comId, { postfixPicId: value });
      setPostOpsPick({ open: false, row: null, value: '', error: '', busy: false });
      load();
      loadCounts();
    } catch (err) {
      setPostOpsPick((prev) => ({ ...prev, busy: false, error: err.message || 'Failed to move voyage.' }));
    }
  };

  const handleMove = async (row) => {
    // Same flags that label the row's button (Post Ops / History), not the active tab.
    const move = coaOpsRowMove(row);
    if (!move) return;
    const toHistory = move === 'history';
    // Legacy getValidate3: a management user picks a Postfix PIC in the Post Ops confirm.
    if (!toHistory && isMgmtUser) {
      setPostOpsPick({ open: true, row, value: '', error: '', busy: false });
      if (!postfixPics.length) {
        fetchCoaPostfixPics()
          .then((list) => setPostfixPics(Array.isArray(list) ? list : []))
          .catch((err) => setPostOpsPick((prev) => ({ ...prev, error: err.message || 'Failed to load Postfix PIC list.' })));
      }
      return;
    }
    // Legacy jConfirm: coa_in_ops_at_glance.php (Post Ops) and coa_in_post_ops.php getValidate2 (History).
    const ok = await confirm({
      title: 'Confirmation',
      message: toHistory
        ? 'Are you sure to send this Nom ID to history ?'
        : 'Are you sure to send this Nom ID to post ops ?',
      confirmLabel: 'OK',
      cancelLabel: 'Cancel',
    });
    if (!ok) return;
    try {
      if (toHistory) await moveVoyageToHistory(row.comId);
      else await moveVoyageToPostOps(row.comId);
      load();
      loadCounts();
    } catch (err) {
      setError(err.message || 'Failed to move voyage.');
    }
  };

  const cards = [
    { title: 'Ops Revenue (YTD)', value: formatMoney(counts.revenue), variant: 'fin', icon: 'revenue' },
    { title: 'In Ops', value: String(counts.ops), variant: 'cnt', icon: 'ops' },
    { title: 'Post Ops', value: String(counts.postops), variant: 'fin', icon: 'postops' },
    { title: 'Completed (History)', value: String(counts.history), variant: 'cnt', icon: 'history' },
  ];

  const showingLabel = total === 0
    ? 'Showing 0 records'
    : `Showing ${Math.min((page - 1) * pageSize + 1, total)} to ${Math.min(page * pageSize, total)} of ${total} entries`;

  const coaOpsExportPayload = () => {
    if (isRelet) {
      return {
        columns: [
          { key: 'index', label: '#' },
          { key: 'coaNo', label: 'COA No.' },
          { key: 'reletNo', label: 'Relet No.' },
          { key: 'coaDate', label: 'Date' },
          { key: 'cargoQty', label: 'QTY (MT)' },
          { key: 'ports', label: 'LP/DP' },
          { key: 'freightInPerMt', label: 'Frt-In ($/MT)' },
          { key: 'freightInAmt', label: 'Frt-In' },
          { key: 'foSurcharge', label: 'FO Surcharge' },
          { key: 'freightOutPerMt', label: 'Frt-Out ($/MT)' },
          { key: 'freightOutAmt', label: 'Frt-Out' },
          { key: 'profit', label: 'Profit' },
          { key: 'vesselName', label: 'Vessel' },
        ],
        rows: rows.map((row) => ({
          index: row.index,
          coaNo: row.coaIdentity || row.coaNo || '',
          reletNo: row.reletNo || '',
          coaDate: row.coaDate || '',
          cargoQty: row.cargoQty || '',
          ports: row.ports || '',
          freightInPerMt: row.freightInPerMt || '',
          freightInAmt: row.freightInAmt || '',
          foSurcharge: row.foSurcharge || '',
          freightOutPerMt: row.freightOutPerMt || '',
          freightOutAmt: row.freightOutAmt || '',
          profit: row.profit || '',
          vesselName: row.vesselName || '',
        })),
        filename: `coa-ops-relets-${statusTab}`,
        title: `COA Ops — Cargo Relets — ${statusTab}`,
      };
    }
    return {
      columns: [
        { key: 'index', label: '#' },
        { key: 'coaNo', label: 'COA No.' },
        { key: 'voyageNo', label: 'Voy No.' },
        { key: 'cpDate', label: 'CP Date' },
        { key: 'vesselName', label: 'Vessel' },
        { key: 'operator', label: 'Operator' },
        { key: 'charterer', label: 'Charterer' },
        { key: 'cargo', label: 'Cargo' },
        { key: 'ports', label: 'LP / DP' },
        { key: 'cargoQty', label: 'QTY (MT)' },
      ],
      rows: rows.map((row) => ({
        index: row.index,
        coaNo: row.coaIdentity || row.coaNo || '',
        voyageNo: row.voyageNo || '',
        cpDate: row.cpDate || '',
        vesselName: row.vesselName || '',
        operator: row.operator || '',
        charterer: row.charterer || '',
        cargo: row.cargo || '',
        ports: row.ports || '',
        cargoQty: row.cargoQty || '',
      })),
      filename: `coa-ops-${statusTab}`,
      title: `COA Ops — ${statusTab}`,
    };
  };

  const handleDownloadExcel = () => {
    const payload = coaOpsExportPayload();
    downloadReportExcel(payload.filename, payload.columns, payload.rows);
  };

  const handleDownloadPdf = async () => {
    await downloadReportPdf(coaOpsExportPayload());
  };

  const handleEmailAttachment = async () => {
    await emailReportAttachment(coaOpsExportPayload());
  };

  const emptyMessage = postOpsDisabled && statusTab === 'postops'
    ? 'Cargo relets skip Post Ops — use In Ops (Active).'
    : isHistoryTab && !isRelet
      ? 'No completed history voyages yet.'
      : 'SORRY CURRENTLY THERE ARE ZERO(0) RECORDS';

  const tradeMeta = TRADE_TYPES.find((item) => item.id === tradeType) || TRADE_TYPES[0];

  const opsReturnTo = useMemo(() => {
    const next = new URLSearchParams(searchParams);
    const query = next.toString();
    return `${coaBasePath(module)}/in-ops${query ? `?${query}` : ''}`;
  }, [module, searchParams]);

  const estimateHref = useCallback((path, fcaId) => {
    const returnTo = encodeURIComponent(opsReturnTo);
    return appPath(`${path}?id=${encodeURIComponent(fcaId)}&returnTo=${returnTo}`);
  }, [opsReturnTo]);

  const costSheetPage = statusTab === 'history' ? 3 : statusTab === 'postops' ? 2 : 1;

  const costSheetPath = useCallback((row, sheet) => (
    appPath(`/internal-user/vc/ops/cost-sheet?comid=${encodeURIComponent(row.comId)}&cost_sheet_id=${encodeURIComponent(sheet.id)}&page=${costSheetPage}${statusTab === 'history' ? '&view=1' : ''}`)
  ), [costSheetPage, statusTab]);

  const handleAddSheetClick = async (row) => {
    if (!row.canAddCostSheet) {
      await alert({
        title: 'Alert',
        message: 'Please make sure the last Voyage Worksheet is Submitted',
        confirmLabel: 'OK',
      });
      return;
    }
    setSheetModal({ open: true, comId: row.comId, sheetName: '' });
  };

  const handleWorksheetLayoutChange = async (row, sheets) => {
    const previous = row.costSheets || [];
    setRows((prev) => prev.map((item) => (
      String(item.comId) === String(row.comId) ? { ...item, costSheets: sheets } : item
    )));
    try {
      await updateOpsVcCostSheetLayout(row.comId, sheets.map((sheet) => ({
        id: sheet.id,
        pinned: Boolean(sheet.pinned),
        sortOrder: sheet.sortOrder,
      })));
    } catch (err) {
      setRows((prev) => prev.map((item) => (
        String(item.comId) === String(row.comId) ? { ...item, costSheets: previous } : item
      )));
      setError(err.message || 'Failed to update worksheet layout.');
    }
  };

  const handleCreateSheet = async () => {
    const sheetName = String(sheetModal.sheetName || '').trim();
    if (!sheetName) {
      await alert({
        title: 'Alert',
        message: 'Please fill the file name',
        confirmLabel: 'OK',
      });
      return;
    }
    setSavingSheet(true);
    setError('');
    try {
      await createOpsVcCostSheet(sheetModal.comId, sheetName);
      setSheetModal({ open: false, comId: '', sheetName: '' });
      load();
    } catch (err) {
      await alert({
        title: 'Alert',
        message: err.message || 'Failed to create Voyage Worksheet sheet.',
        confirmLabel: 'OK',
      });
    } finally {
      setSavingSheet(false);
    }
  };

  return (
    <>
      <CoaListHeaderActions
        search={searchInput}
        onSearchChange={(value) => {
          setSearchInput(value);
          updateQuery({ q: value || null });
        }}
        searchPlaceholder="Search vessel / COA"
        businessTypes={businessTypes}
        businessType={businessType}
        onBusinessTypeChange={(value) => {
          rememberBusinessType(BUSINESS_TYPE_KEYS.coa, value);
          setBusinessType(value);
          updateQuery({ selBType: value });
        }}
        extra={(
          <>
            <CardSelect
              options={TRADE_TYPES.map((item) => ({ id: item.id, name: item.label }))}
              value={tradeType}
              leadingDot={tradeMeta.color}
              tone="muted"
              ariaLabel="Contract trade type"
              placeholder="Trade type"
              onChange={(value) => {
                const next = parseTradeType(value);
                setTradeType(next);
                const nextTab = next === 'relet' && statusTab === 'postops'
                  ? 'ops'
                  : statusTab;
                if (nextTab !== statusTab) setStatusTab(nextTab);
                updateQuery({
                  tradeType: next,
                  tab: nextTab,
                });
              }}
            />
            <CardSelect
              options={yearOptions}
              value={yearFilter}
              tone="muted"
              ariaLabel="Year"
              placeholder="All Years"
              onChange={(value) => {
                const next = value || 'all';
                setYearFilter(next);
                updateQuery({ year: next });
              }}
            />
          </>
        )}
        extraKey={`${tradeType}|${yearFilter}|${statusTab}`}
      />

      <div className={`zafira-page ${styles.page}`}>
        <LoadingOverlay
          show={loading || savingSheet}
          fullScreen={false}
          label={savingSheet ? 'Creating sheet…' : 'Loading COA operations…'}
        />
        {error ? <div className={styles.error}>{error}</div> : null}

        <div className={styles.hcardGrid}>
          {cards.map((card) => (
            <article
              key={card.title}
              className={`${styles.hcard} ${card.variant === 'cnt' ? styles.hcardCnt : styles.hcardFin}`}
            >
              <div className={styles.hcardHead}>
                <div className={styles.hcardIcon}>
                  <HighlightIcon name={card.icon} />
                </div>
              </div>
              <span className={styles.hcardLabel}>{card.title}</span>
              <div className={styles.hcardValue}>{card.value}</div>
            </article>
          ))}
        </div>

        <div className={styles.statusTabs} role="tablist" aria-label="Ops status">
          {OPS_TABS.map((tab) => {
            const disabled = tab.id === 'postops' && postOpsDisabled;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={statusTab === tab.id}
                aria-disabled={disabled}
                disabled={disabled}
                title={disabled
                  ? 'Post Ops is only available for Spot voyages'
                  : undefined}
                className={`${styles.statusTab} ${statusTab === tab.id ? styles.statusTabActive : ''} ${disabled ? styles.statusTabDisabled : ''}`}
                onClick={() => {
                  if (disabled) return;
                  setStatusTab(tab.id);
                  updateQuery({ tab: tab.id });
                }}
              >
                <TabIcon id={tab.id} />
                {tab.label}
                <span className={styles.tabCount}>{counts[tab.id] ?? 0}</span>
              </button>
            );
          })}
        </div>

        <ScrollableTable
          flushTop
          pageSize={pageSize}
          onPageSizeChange={setPageSize}
          toolbarStart={(
            <GridDownloadMenu
              onDownloadExcel={handleDownloadExcel}
              onDownloadPdf={handleDownloadPdf}
              onEmailAttachment={handleEmailAttachment}
            />
          )}
          toolbarRight={showingLabel}
          footer={<SopfPagination page={page} pageSize={pageSize} total={total} onPageChange={setPage} />}
        >
          {isRelet ? (
            <table className={styles.grid}>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Relet No.</th>
                  <th>Date</th>
                  <th>QTY (MT)</th>
                  <th>LP/DP</th>
                  <th>Frt-In ($/MT)</th>
                  <th>Frt-In</th>
                  <th>FO Surcharge</th>
                  <th>Frt-Out ($/MT)</th>
                  <th>Frt-Out</th>
                  <th>Profit</th>
                  <th>Vessel</th>
                  <th>Status</th>
                  <th>Edit</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={15} className={styles.emptyCell}>{emptyMessage}</td>
                  </tr>
                ) : rows.map((row) => (
                  <tr key={row.fcaId}>
                    <td className={`${styles.accentCell} ${styles.accentRelet}`}>{row.index}</td>
                    <td>
                      <div className={styles.opsCell}>
                        <span className={styles.coaNo}>{liveValue(row.coaIdentity || row.coaNo)}</span>
                        <span className={styles.subNo}>{liveValue(row.reletNo)}</span>
                        <span className={`${styles.typeChip} ${styles.typeChipRelet}`}>Cargo Relet</span>
                      </div>
                    </td>
                    <td className={styles.cellNum}>{liveValue(row.coaDate)}</td>
                    <td className={styles.cellNum}>{liveValue(row.cargoQty)}</td>
                    <td>
                      <span className={styles.trunc} title={liveValue(row.ports)}>{liveValue(row.ports)}</span>
                    </td>
                    <td className={styles.cellNum}>{liveValue(row.freightInPerMt)}</td>
                    <td className={styles.cellNum}>{liveValue(row.freightInAmt)}</td>
                    <td className={styles.cellNum}>{liveValue(row.foSurcharge)}</td>
                    <td className={styles.cellNum}>{liveValue(row.freightOutPerMt)}</td>
                    <td className={styles.cellNum}>{liveValue(row.freightOutAmt)}</td>
                    <td className={styles.cellNum}>{liveValue(row.profit)}</td>
                    <td>{liveValue(row.vesselName)}</td>
                    <td>
                      <span className={`${styles.statusPill} ${row.fixed ? styles.statusActive : styles.statusDraft}`}>
                        {row.fixed ? 'Active' : 'Draft'}
                      </span>
                    </td>
                    <td className={styles.cellCenter}>
                      <Link
                        className={styles.iconBtn}
                        to={isHistoryTab ? coaPath(`cargo-relet/${row.fcaId}?view=1`) : coaPath(`cargo-relet/${row.fcaId}`)}
                        title={isHistoryTab ? 'View Cargo Relet' : 'Edit Cargo Relet'}
                      >
                        {isHistoryTab ? <i className="bi bi-eye" aria-hidden /> : <EditRecapIcon size={13} />}
                      </Link>
                    </td>
                    <td>
                      <span className={styles.dash}>—</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className={styles.grid}>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Voy No.</th>
                  <th>CP Date</th>
                  <th>Vessel</th>
                  <th>Operator</th>
                  {statusTab === 'postops' ? <th>Postfix PIC</th> : null}
                  <th>Charterer</th>
                  <th>Cargo</th>
                  <th>LP / DP</th>
                  <th>QTY (MT)</th>
                  <th>Worksheet</th>
                  <th className={glanceStyles.iconTh} title="Compare Working Sheets"><CompareIcon /></th>
                  <th className={styles.cellCenter}>Fin.</th>
                  <th>Alerts</th>
                  <th>Next</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={statusTab === 'postops' ? 15 : 14} className={styles.emptyCell}>{emptyMessage}</td>
                  </tr>
                ) : rows.map((row) => {
                  const sheets = row.costSheets || [];
                  const canCompare = canCompareSheets && sheets.length > 0;
                  return (
                  <tr key={`${row.comId}-${row.fcaId}`}>
                    <td className={`${styles.accentCell} ${styles.accentCoa}`}>{row.index}</td>
                    <td>
                      <div className={styles.opsCell}>
                        <span className={styles.coaNo}>{liveValue(row.coaIdentity || row.coaNo)}</span>
                        <span className={styles.subNo}>{liveValue(row.voyageNo)}</span>
                        <span className={`${styles.typeChip} ${styles.typeChipSpot}`}>Spot</span>
                      </div>
                    </td>
                    <td className={styles.cellNum}>{liveValue(row.cpDate)}</td>
                    <td>{liveValue(row.vesselName)}</td>
                    <td>
                      {/* Legacy coa_in_ops_at_glance.php / coa_in_post_ops.php: management users change the operator. */}
                      {isMgmtUser && !isHistoryTab ? (
                        <div className={`${pageStyles.operatorSelect} ${glanceStyles.opSelect}`}>
                          <CoaCardSelect
                            label="Operator"
                            value={row.operatorId}
                            options={operators}
                            placeholder="---Select from list---"
                            onChange={(value) => handleOperatorChange(row, value)}
                          />
                        </div>
                      ) : liveValue(row.operator)}
                    </td>
                    {statusTab === 'postops' ? <td>{liveValue(row.postfixPic)}</td> : null}
                    <td>
                      <span className={styles.trunc} title={liveValue(row.charterer)}>{liveValue(row.charterer)}</span>
                    </td>
                    <td>{liveValue(row.cargo)}</td>
                    <td>
                      <span className={styles.trunc} title={liveValue(row.ports)}>{liveValue(row.ports)}</span>
                    </td>
                    <td className={styles.cellNum}>{liveValue(row.cargoQty)}</td>
                    <td>
                      <OpsVcWorksheetStack
                        viewOnly={isHistoryTab}
                        sheets={sheets}
                        sheetHref={(sheet) => costSheetPath(row, sheet)}
                        onAdd={statusTab === 'ops' ? () => handleAddSheetClick(row) : undefined}
                        onLayoutChange={isHistoryTab ? undefined : (nextSheets) => handleWorksheetLayoutChange(row, nextSheets)}
                      />
                    </td>
                    <td>
                      <div className={glanceStyles.docCenter}>
                        <button
                          type="button"
                          className={`${glanceStyles.cmpBtn} ${canCompare ? '' : glanceStyles.cmpBtnDisabled}`}
                          title={canCompare ? 'Compare Working Sheets' : 'No worksheet yet'}
                          disabled={!canCompare}
                          onClick={() => canCompare && setCompareModal({ open: true, comId: row.comId })}
                        >
                          <CompareIcon />
                        </button>
                      </div>
                    </td>
                    <td className={styles.cellCenter}>
                      <Link
                        className={styles.iconBtn}
                        to={estimateHref('/internal-user/sopf/viewestimate', row.fcaId)}
                        title="Financials"
                      >
                        <i className="bi bi-eye" aria-hidden />
                      </Link>
                    </td>
                    <td>
                      {row.alert ? (
                        <span className={styles.alertPill} title={row.alert}>
                          <i className="bi bi-exclamation-triangle" aria-hidden />
                          <span className={styles.trunc}>{row.alert}</span>
                        </span>
                      ) : (
                        <span className={styles.dash}>—</span>
                      )}
                    </td>
                    <td>
                      {row.canMoveToPostOps ? (
                        <button type="button" className={styles.pillNext} onClick={() => handleMove(row)}>
                          Post Ops
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M5 12h14" />
                            <path d="M13 6l6 6-6 6" />
                          </svg>
                        </button>
                      ) : row.canMoveToHistory ? (
                        <button type="button" className={styles.pillNext} title="Push to History" onClick={() => handleMove(row)}>
                          History
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M5 12h14" />
                            <path d="M13 6l6 6-6 6" />
                          </svg>
                        </button>
                      ) : (
                        <span className={styles.dash}>—</span>
                      )}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </ScrollableTable>

        {sheetModal.open ? (
          <div className={pageStyles.modalBackdrop} role="dialog" aria-modal="true">
            <div className={pageStyles.modal}>
              <div className={pageStyles.modalHeader}>
                <h4>Add Voyage Worksheet</h4>
                <button
                  type="button"
                  className={pageStyles.dangerIcon}
                  onClick={() => setSheetModal({ open: false, comId: '', sheetName: '' })}
                  aria-label="Close"
                >
                  ×
                </button>
              </div>
              <p className={pageStyles.muted}>Please enter Voyage Worksheet Name and Submit</p>
              <FilterField id="coa-ops-sheet-name" label="Voyage Worksheet Name">
                <TextInput
                  id="coa-ops-sheet-name"
                  value={sheetModal.sheetName}
                  onChange={(e) => setSheetModal((prev) => ({ ...prev, sheetName: e.target.value }))}
                  placeholder="Voyage Worksheet Name"
                />
              </FilterField>
              <div className={pageStyles.toolbarActions} style={{ marginTop: 12 }}>
                <Button label={savingSheet ? 'Submitting…' : 'Submit'} onClick={handleCreateSheet} disabled={savingSheet} />
                <Button
                  variant="outline"
                  label="Cancel"
                  onClick={() => setSheetModal({ open: false, comId: '', sheetName: '' })}
                  disabled={savingSheet}
                />
              </div>
            </div>
          </div>
        ) : null}

        <CoaOperatorDialog
          open={postOpsPick.open}
          title="Confirmation"
          message="Are you sure to send this Nom ID to post ops ?"
          label="Postfix PIC"
          confirmLabel="OK"
          hideCancel={false}
          operators={postfixPics}
          value={postOpsPick.value}
          error={postOpsPick.error}
          busy={postOpsPick.busy}
          onChange={(value) => setPostOpsPick((prev) => ({ ...prev, value, error: '' }))}
          onSend={sendPostOpsWithPic}
          onClose={() => setPostOpsPick({ open: false, row: null, value: '', error: '', busy: false })}
        />
        <OpsVcCompareSheetsModal
          open={compareModal.open}
          comId={compareModal.comId}
          onClose={() => setCompareModal({ open: false, comId: '' })}
        />
      </div>
    </>
  );
}
