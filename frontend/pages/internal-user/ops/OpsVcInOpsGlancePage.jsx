import React, { useCallback, useEffect, useState } from 'react';
import useTimedFlash from '../../../hooks/useTimedFlash.js';
import { useSearchParams } from 'react-router-dom';
import {
  Button,
  FilterField,
  LoadingOverlay,
  TextInput,
  useAlert,
  useConfirm,
} from '@bainbridge/shared-ui';
import { appPath } from '@bainbridge/shared-routing';
import { getUser } from '@bainbridge/shared-auth';
import useDebouncedValue from '../../../hooks/useDebouncedValue.js';
import { fetchVcBusinessTypes } from '../../../services/vcDashboard.js';
import {
  createOpsVcCostSheet,
  deactivateOpsVcEntry,
  fetchInOpsAtGlance,
  fetchOpsVcOperators,
  fetchOpsVcYears,
  moveOpsVcToPostOps,
  updateOpsVcCostSheetLayout,
  updateOpsVcOperator,
} from '../../../services/opsVc.js';
import CoaCardSelect from '../coa/CoaCardSelect.jsx';
import { knownOperatorId } from './opsOperator.js';
import OpsVcListHeaderActions from './OpsVcListHeaderActions.jsx';
import { readOpsVcBusinessType, rememberOpsVcBusinessType, useOpsVcScrollRestore } from './opsVcListFilters.js';
import OpsVcCompareSheetsModal from './OpsVcCompareSheetsModal.jsx';
import OpsVoyageStatusModal, { VoyageStatusButton } from './OpsVoyageStatusModal.jsx';
import OpsVcWorksheetStack from './OpsVcWorksheetStack.jsx';
import {
  AlertIcon,
  ArrowIcon,
  CashflowChipIcon,
  ChipLink,
  CompareIcon,
  DaChipIcon,
  DEFAULT_PAGE_SIZE,
  FaChipIcon,
  LaytimeChipIcon,
  LettersChipIcon,
  OpsVcGlanceTable,
  SPOT_OPS_EXPORT_COLUMNS,
  SofChipIcon,
  VoyDocsCell,
  alertLabels,
  formatLastUpdated,
  mapSpotOpsExportRows,
  portLines,
  stickyColClasses,
} from './OpsVcGlanceUi.jsx';
import OpsVcTaskWidgets from './OpsVcTaskWidgets.jsx';
import OpsVcStatusTabs from './OpsVcStatusTabs.jsx';
import pageStyles from './OpsPages.module.css';
import styles from './OpsVcInOpsGlancePage.module.css';

const FLASH = {
  6: { type: 'success', text: 'Nomination sent to "Post Ops".' },
  3: { type: 'success', text: 'Status changed successfully.' },
  4: { type: 'success', text: 'New sheet added successfully.' },
};

const PAGE_CONTEXT = 1;

function currentUserOperator(operators = []) {
  const user = getUser();
  const userId = user?.id != null ? String(user.id) : '';
  if (!userId) return { id: '', name: user?.name || '' };
  const match = operators.find((opt) => String(opt.id) === userId);
  return {
    id: match ? String(match.id) : userId,
    name: match?.name || user?.name || '',
  };
}

function resolveOperator(row, operators = []) {
  if (row?.operatorId) {
    const id = knownOperatorId(row.operatorId, operators);
    if (!id) return { id: '', name: '' };
    return {
      id,
      name: row.operatorName
        || operators.find((opt) => String(opt.id) === id)?.name
        || '',
    };
  }
  return currentUserOperator(operators);
}

export default function OpsVcInOpsGlancePage() {
  const confirm = useConfirm();
  const alert = useAlert();
  const [searchParams, setSearchParams] = useSearchParams();
  const [businessTypes, setBusinessTypes] = useState([]);
  const [years, setYears] = useState([]);
  const [operators, setOperators] = useState([]);
  const [businessType, setBusinessType] = useState(() => readOpsVcBusinessType(searchParams));
  const [year, setYear] = useState(searchParams.get('selYear') || String(new Date().getFullYear()));
  const [searchInput, setSearchInput] = useState('');
  const [rows, setRows] = useState([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [total, setTotal] = useState(0);
  const [canEditOperator, setCanEditOperator] = useState(false);
  const [canCompareSheets, setCanCompareSheets] = useState(false);
  const [loading, setLoading] = useState(true);
  const [savingSheet, setSavingSheet] = useState(false);
  const [error, setError] = useState('');
  const [sheetModal, setSheetModal] = useState({ open: false, comId: '', sheetName: '' });
  const [compareModal, setCompareModal] = useState({ open: false, comId: '' });
  const [voyageStatusRow, setVoyageStatusRow] = useState(null);
  const debouncedSearch = useDebouncedValue(searchInput, 300);
  const flashMsg = searchParams.get('msg');
  const flash = useTimedFlash(flashMsg != null && flashMsg !== '' ? FLASH[Number(flashMsg)] : null);
  const updateQuery = (patch) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(patch).forEach(([key, value]) => {
      if (value == null || value === '') next.delete(key);
      else next.set(key, String(value));
    });
    setSearchParams(next, { replace: true });
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [types, yearOptions, operatorOptions, data] = await Promise.all([
        fetchVcBusinessTypes(businessType),
        fetchOpsVcYears(),
        fetchOpsVcOperators(),
        fetchInOpsAtGlance({
          selBType: businessType,
          selYear: year,
          search: debouncedSearch,
          page,
          pageSize,
        }),
      ]);
      setBusinessTypes(types);
      setYears(yearOptions);
      setOperators(Array.isArray(operatorOptions) ? operatorOptions : []);
      setRows(data.records || []);
      setTotal(data.recordsTotal || 0);
      setCanEditOperator(true);
      setCanCompareSheets(Boolean(data.canCompareSheets));
    } catch (err) {
      setError(err.message || 'Failed to load In Ops at a glance.');
    } finally {
      setLoading(false);
    }
  }, [businessType, debouncedSearch, page, pageSize, year]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPage(1); }, [businessType, debouncedSearch, year, pageSize]);
  useOpsVcScrollRestore('ops', !loading);

  const handleOperatorChange = async (row, operatorId) => {
    try {
      await updateOpsVcOperator(row.comId, operatorId);
      setRows((prev) => prev.map((item) => (
        String(item.comId) === String(row.comId)
          ? {
            ...item,
            operatorId,
            operatorName: operators.find((opt) => String(opt.id) === String(operatorId))?.name || '',
          }
          : item
      )));
    } catch (err) {
      setError(err.message || 'Failed to update operator.');
    }
  };

  const handleDeactivate = async (row) => {
    const voyNo = row.voyageNo || row.message || '—';
    const ok = await confirm({
      title: 'Cancel this voyage?',
      message: `Are you sure you want to cancel Voy no. ${voyNo}?`,
      confirmLabel: 'Confirm',
      hideCancel: true,
      tone: 'warning',
    });
    if (!ok) return;
    try {
      await deactivateOpsVcEntry(row.comId);
      updateQuery({ msg: 3 });
      load();
    } catch (err) {
      setError(err.message || 'Failed to cancel voyage.');
    }
  };

  const handlePostOps = async (row) => {
    const ok = await confirm({
      title: 'Push to Post Ops',
      message: `Are you sure to send Nom ID ${row.message} to Post Ops?`,
      confirmLabel: 'Post Ops',
    });
    if (!ok) return;
    try {
      await moveOpsVcToPostOps(row.comId);
      updateQuery({ msg: 6 });
      load();
    } catch (err) {
      setError(err.message || 'Failed to move voyage to Post Ops.');
    }
  };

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
      updateQuery({ msg: 4 });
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

  const costSheetPath = (row, sheet) => (
    appPath(`/internal-user/vc/ops/cost-sheet?comid=${encodeURIComponent(row.comId)}&cost_sheet_id=${encodeURIComponent(sheet.id)}&page=1`)
  );

  return (
    <>
      <OpsVcListHeaderActions
        search={searchInput}
        onSearchChange={setSearchInput}
        searchPlaceholder="Search Voy No, vessel…"
        businessTypes={businessTypes}
        businessType={businessType}
        onBusinessTypeChange={(value) => {
          rememberOpsVcBusinessType(value);
          setBusinessType(value);
          updateQuery({ selBType: value, msg: '' });
        }}
        years={years}
        year={year}
        onYearChange={(value) => {
          setYear(value);
          updateQuery({ selYear: value, msg: '' });
        }}
      />

      <div className={`zafira-page ${pageStyles.page}`}>
        {loading || savingSheet ? (
          <LoadingOverlay active label={savingSheet ? 'Creating sheet…' : 'Loading In Ops at a glance…'} />
        ) : null}
        {flash ? <div className={pageStyles.flashSuccess}>{flash.text}</div> : null}
        {error ? <div className={pageStyles.error}>{error}</div> : null}

        <OpsVcTaskWidgets rows={rows} pageContext={PAGE_CONTEXT} />

        <div>
          <OpsVcStatusTabs />

          <OpsVcGlanceTable
            accent="spot"
            flushTop
            stickyStart
            page={page}
            pageSize={pageSize}
            total={total}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            showingLabel={`Showing ${rows.length} of ${total} operations`}
            exportTitle="Spot Ops"
            exportFilename="spot-ops"
            exportColumns={SPOT_OPS_EXPORT_COLUMNS}
            exportRows={mapSpotOpsExportRows(rows, page, pageSize)}
          >
              <thead>
                <tr>
                  <th className={stickyColClasses.index}>#</th>
                  <th className={stickyColClasses.voyage}>Voy No.</th>
                  <th className={stickyColClasses.vessel}>Vessel</th>
                  <th>Status</th>
                  <th>CP Date</th>
                  <th>Operator</th>
                  <th>Cargo</th>
                  <th>Worksheet</th>
                  <th className={styles.iconTh} title="Compare Working Sheets"><CompareIcon /></th>
                  <th>LP / DP</th>
                  <th>CHRT DESK</th>
                  <th>Charterer</th>
                  <th>Voyage Letters</th>
                  <th>Ports</th>
                  <th>Port Activity</th>
                  <th>Contract Finance</th>
                  <th>Next</th>
                </tr>
              </thead>
              <tbody>
                {!rows.length && !loading ? (
                  <tr>
                    <td colSpan={17} className={styles.emptyCell}>
                      SORRY CURRENTLY THERE ARE ZERO(0) RECORDS
                    </td>
                  </tr>
                ) : rows.map((row, index) => {
                  const sheets = row.costSheets || [];
                  const alerts = alertLabels(row);
                  const canCompare = canCompareSheets && sheets.length > 0;
                  const hasWorksheet = sheets.length > 0;
                  const operator = resolveOperator(row, operators);
                  const voyageReportHref = row.vesselImoNo
                    ? appPath(`/internal-user/vc/ops/voyage-report?vesselimono=${encodeURIComponent(row.vesselImoNo)}&comid=${encodeURIComponent(row.comId)}&page=1&type=VC&selYear=${encodeURIComponent(year)}`)
                    : '';
                  return (
                    <tr key={row.comId}>
                      <td className={`${styles.itemCell} ${stickyColClasses.index}`}>{(page - 1) * pageSize + index + 1}.</td>
                      <td className={stickyColClasses.voyage}>
                        <div className={styles.opsCell}>
                          <span className={styles.primary}>
                            <span>{row.voyageNo || '—'}</span>
                            <VoyageStatusButton
                              enabled={hasWorksheet}
                              onClick={() => setVoyageStatusRow(row)}
                            />
                          </span>
                          <span className={styles.sub}>{row.message || '—'}</span>
                        </div>
                      </td>
                      <td className={`${stickyColClasses.vessel}${row.isPeriod ? ` ${styles.periodVessel}` : ''}`}>
                        <div className={styles.opsCell}>
                          <span className={styles.primary}>{row.vesselName || '—'}</span>
                          <span className={styles.sub}>{row.vesselType || '—'}</span>
                          <VoyDocsCell
                            className={styles.vesselDocs}
                            fcaId={row.fcaId}
                            rttype={1}
                            voyageReportHref={voyageReportHref}
                            documentsHref={appPath(`/internal-user/vc/ops/documents?comid=${encodeURIComponent(row.comId)}&page=1`)}
                            onDeactivate={row.canDeactivate ? () => handleDeactivate(row) : undefined}
                          />
                        </div>
                      </td>
                      <td>
                        <div className={styles.alertStack}>
                          {alerts.map((label) => (
                            <span key={label} className={styles.alertPill}>
                              <AlertIcon />
                              {label}
                            </span>
                          ))}
                          {!alerts.length ? <span className={styles.muted}>—</span> : null}
                        </div>
                      </td>
                      <td>
                        <div className={styles.opsCell}>
                          <span className={styles.cpDate}>{row.cpDate || '—'}</span>
                          {row.contractType ? (
                            <span className={styles.contractChip}>{row.contractType}</span>
                          ) : null}
                        </div>
                      </td>
                      <td>
                        <div className={styles.opCell}>
                          {canEditOperator ? (
                            <div className={`${pageStyles.operatorSelect} ${styles.opSelect}`}>
                              <CoaCardSelect
                                label="Operator"
                                value={operator.id}
                                options={operators}
                                placeholder="---Select from list---"
                                onChange={(value) => handleOperatorChange(row, value)}
                              />
                            </div>
                          ) : (
                            <span className={styles.primary}>{operator.name || '—'}</span>
                          )}
                          <div className={styles.opStamp}>
                            <span className={styles.opName}>{row.lastUpdatedBy || operator.name || '—'}</span>
                            <span className={styles.opTime}>{formatLastUpdated(row.lastUpdatedAt)}</span>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className={styles.trunc} title={row.materialName || ''}>{row.materialName || '—'}</span>
                      </td>
                      <td>
                        <OpsVcWorksheetStack
                          sheets={sheets}
                          sheetHref={(sheet) => costSheetPath(row, sheet)}
                          onAdd={() => handleAddSheetClick(row)}
                          onLayoutChange={(nextSheets) => handleWorksheetLayoutChange(row, nextSheets)}
                        />
                      </td>
                      <td>
                        <div className={styles.docCenter}>
                          <button
                            type="button"
                            className={`${styles.cmpBtn} ${canCompare ? '' : styles.cmpBtnDisabled}`}
                            title={canCompare ? 'Compare Working Sheets' : 'No worksheet yet'}
                            disabled={!canCompare}
                            onClick={() => canCompare && setCompareModal({ open: true, comId: row.comId })}
                          >
                            <CompareIcon />
                          </button>
                        </div>
                      </td>
                      <td>
                        {portLines(row.ports).length ? (
                          <div className={styles.route} title={row.ports || ''}>
                            {portLines(row.ports).map((line, index) => <span key={`${line}-${index}`}>{line}</span>)}
                          </div>
                        ) : (
                          <span className={styles.muted}>—</span>
                        )}
                      </td>
                      <td>
                        <span className={styles.trunc} title={row.charteringTeam || ''}>{row.charteringTeam || '—'}</span>
                      </td>
                      <td>
                        <span className={styles.trunc} title={row.charterer || ''}>{row.charterer || '—'}</span>
                      </td>
                      <td>
                        <div className={styles.chipStack}>
                          <ChipLink to={appPath(`/internal-user/vc/ops/agency-letter?comid=${encodeURIComponent(row.comId)}&tab=1&page=1`)}>
                            <LettersChipIcon />
                            Letters
                          </ChipLink>
                        </div>
                      </td>
                      <td>
                        <div className={styles.chipStack}>
                          <ChipLink to={appPath(`/internal-user/vc/ops/pda-fda?comid=${encodeURIComponent(row.comId)}&page=1`)}>
                            <DaChipIcon />
                            DA
                          </ChipLink>
                        </div>
                      </td>
                      <td>
                        <div className={styles.chipStack}>
                          <ChipLink
                            to={appPath(`/internal-user/vc/ops/sof?comid=${encodeURIComponent(row.comId)}&page=1`)}
                            disabled={!hasWorksheet}
                          >
                            <SofChipIcon />
                            SOF
                          </ChipLink>
                          <ChipLink
                            to={appPath(`/internal-user/vc/ops/laytime?comid=${encodeURIComponent(row.comId)}&page=1`)}
                            disabled={!hasWorksheet}
                          >
                            <LaytimeChipIcon />
                            Laytime
                          </ChipLink>
                        </div>
                      </td>
                      <td>
                        <div className={styles.chipStack}>
                          <ChipLink
                            to={appPath(`/internal-user/vc/ops/payment-grid?comid=${encodeURIComponent(row.comId)}&page=1`)}
                            title="Contract Finance"
                          >
                            <FaChipIcon />
                            F&amp;A
                          </ChipLink>
                          <ChipLink to={appPath(`/internal-user/vc/ops/soa-report?comid=${encodeURIComponent(row.comId)}&page=1`)}>
                            <CashflowChipIcon />
                            Voyage Cashflow
                          </ChipLink>
                        </div>
                      </td>
                      <td>
                        <div className={styles.nextActions}>
                          {row.canMoveToPostOps ? (
                            <button type="button" className={styles.pillAction} onClick={() => handlePostOps(row)}>
                              Post Ops
                              <ArrowIcon />
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
          </OpsVcGlanceTable>
        </div>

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
              <FilterField id="ops-vc-sheet-name" label="Voyage Worksheet Name">
                <TextInput
                  id="ops-vc-sheet-name"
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

        <OpsVcCompareSheetsModal
          open={compareModal.open}
          comId={compareModal.comId}
          onClose={() => setCompareModal({ open: false, comId: '' })}
        />
        <OpsVoyageStatusModal
          open={Boolean(voyageStatusRow)}
          row={voyageStatusRow}
          mode="vc"
          pageContext={1}
          onClose={() => setVoyageStatusRow(null)}
        />
      </div>
    </>
  );
}
