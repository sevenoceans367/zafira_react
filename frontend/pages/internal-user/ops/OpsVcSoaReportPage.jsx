import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { LoadingOverlay } from '@bainbridge/shared-ui';
import { appPath } from '@bainbridge/shared-routing';
import { CONTRACT_FINANCE_PROFILES } from './contractFinanceProfiles.js';
import VoyageOpsHeading from './VoyageOpsHeading.jsx';
import OpsVcSoaReportHeaderActions from './OpsVcSoaReportHeaderActions.jsx';
import styles from './OpsVcSoaReportPage.module.css';

function parseMoney(value) {
  if (value == null || value === '') return null;
  const n = Number(String(value).replace(/[$,\s]/g, ''));
  return Number.isFinite(n) ? n : null;
}

function formatUsd(value) {
  const n = typeof value === 'number' ? value : parseMoney(value);
  if (n == null) return '—';
  const abs = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return n < 0 ? `-$${abs}` : `$${abs}`;
}

function formatCell(value) {
  if (value == null || value === '') return '—';
  return String(value);
}

function balanceKind(balance, { balanceRed } = {}) {
  const n = parseMoney(balance);
  if (n == null || (n === 0 && !balanceRed && (balance === '' || balance == null))) {
    return 'settled';
  }
  if (n === 0) return 'settled';
  if (n > 0 || balanceRed) return 'owed';
  return 'credit';
}

function BalanceFlag({ balance, balanceRed = false, withLabel = false }) {
  if (balance == null || balance === '') {
    return <span className={styles.balFlagSettled}>—</span>;
  }
  const kind = balanceKind(balance, { balanceRed });
  const className = [
    styles.balFlag,
    kind === 'owed' ? styles.balFlagOwed : null,
    kind === 'settled' ? styles.balFlagSettled : null,
    kind === 'credit' ? styles.balFlagCredit : null,
  ].filter(Boolean).join(' ');

  const label = kind === 'owed' ? 'Outstanding' : kind === 'credit' ? 'Credit' : 'No Activity';

  return (
    <span className={className}>
      {kind === 'owed' ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M7 17 17 7" />
          <path d="M8 7h9v9" />
        </svg>
      ) : kind === 'credit' ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M20 6 9 17l-5-5" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden>
          <path d="M6 12h12" />
        </svg>
      )}
      {formatCell(balance)}
      {withLabel ? <span className={styles.balFlagLabel}>{`· ${label}`}</span> : null}
    </span>
  );
}

function TrendBadge({ kind, label }) {
  const className = [
    styles.cfTrend,
    kind === 'owed' ? styles.cfTrendOwed : null,
    kind === 'settled' ? styles.cfTrendSettled : null,
    kind === 'credit' ? styles.cfTrendCredit : null,
  ].filter(Boolean).join(' ');

  return (
    <span className={className}>
      {kind === 'owed' ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M7 17 17 7" />
          <path d="M8 7h9v9" />
        </svg>
      ) : kind === 'credit' ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M20 6 9 17l-5-5" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden>
          <path d="M6 12h12" />
        </svg>
      )}
      {label}
    </span>
  );
}

/** Pair label/value cells into a Basis / Rate string. */
function formatBasis(cells) {
  const rest = (cells || []).slice(1).map((c) => String(c ?? '').trim()).filter(Boolean);
  if (!rest.length) return '';

  const parts = [];
  for (let i = 0; i < rest.length; i += 1) {
    const cur = rest[i];
    const next = rest[i + 1];
    const curIsLabel = next != null
      && !/^[\d.,+\-]+$/.test(cur)
      && (/rate|qty|days|demm|comm|grade|mt|%|lump/i.test(cur) || /^[\d.,+\-]+/.test(next));
    if (curIsLabel) {
      parts.push(`${cur} ${next}`);
      i += 1;
    } else {
      parts.push(cur);
    }
  }
  return parts.join(' · ');
}

function mapLineRow(row) {
  const cells = (row.cells || []).map((c) => String(c ?? '').trim());
  const hasAmounts = Boolean(row.estimated || row.colB || row.colC || row.balance);
  const firstEmpty = !cells[0];
  const trailingLabel = cells[4] || '';
  const isSubtotal = Boolean(row.strong)
    || (firstEmpty && hasAmounts)
    || (firstEmpty && trailingLabel);

  let description = cells[0];
  let basis = formatBasis(cells);

  if (!description && trailingLabel) {
    description = trailingLabel;
    basis = cells.slice(1, 4).filter(Boolean).join(' · ');
  }

  if (isSubtotal && !description) {
    description = 'Subtotal';
    basis = '';
  }

  // Freight qty row → read as freight line item
  if (/^qty$/i.test(cells[0] || '')) {
    description = 'Freight';
    const qty = cells[1] ? `Qty ${cells[1]}` : 'Qty';
    const level = cells[2] || '';
    const rate = cells[3] || '';
    basis = [qty, level && rate ? `${level} ${rate}` : level || rate].filter(Boolean).join(' · ');
  }

  return {
    type: isSubtotal ? 'subtotal' : 'line',
    description: description || '—',
    basis,
    estimated: row.estimated,
    colB: row.colB,
    colC: row.colC,
    balance: row.balance,
    balanceRed: Boolean(row.balanceRed),
  };
}

function sectionHasActivity(section) {
  const bal = parseMoney(section?.totals?.balance) || 0;
  const colB = parseMoney(section?.totals?.colB) || 0;
  const colC = parseMoney(section?.totals?.colC) || 0;
  const est = parseMoney(section?.totals?.estimated) || 0;
  return bal !== 0 || colB !== 0 || colC !== 0 || est !== 0;
}

function collectionPct(section) {
  const invoiced = parseMoney(section?.totals?.colB) || 0;
  const received = parseMoney(section?.totals?.colC) || 0;
  if (invoiced <= 0) return 0;
  // Floor so an open balance never reads "100%" (2,799,581 of 2,807,397 paid is 99%).
  return Math.max(0, Math.min(100, Math.floor((received / invoiced) * 100)));
}

function buildKpis(receivables, payables) {
  const recvBal = parseMoney(receivables?.totals?.balance) || 0;
  const payBal = parseMoney(payables?.totals?.balance) || 0;
  const recvInvoiced = parseMoney(receivables?.totals?.colB) || 0;
  const recvReceived = parseMoney(receivables?.totals?.colC) || 0;
  const payPo = parseMoney(payables?.totals?.colB) || 0;
  const payPaid = parseMoney(payables?.totals?.colC) || 0;
  const net = recvBal - payBal;

  const recvActive = sectionHasActivity(receivables);
  const payActive = sectionHasActivity(payables);

  return {
    receivables: {
      value: recvBal,
      sub: recvActive
        ? `${formatUsd(recvReceived)} received of ${formatUsd(recvInvoiced)} invoiced`
        : 'No receivables activity yet',
      trend: recvBal > 0 ? 'owed' : recvActive ? 'settled' : 'settled',
      trendLabel: recvBal > 0 ? 'Outstanding' : recvActive ? 'Settled' : 'No Activity',
    },
    payables: {
      value: payBal,
      sub: payActive
        ? `${formatUsd(payPaid)} paid of ${formatUsd(payPo)} PO made`
        : 'No purchase orders raised yet',
      trend: payBal > 0 ? 'owed' : 'settled',
      trendLabel: payBal > 0 ? 'Outstanding' : 'No Activity',
    },
    net: {
      value: net,
      sub: 'Receivables balance less Payables balance',
      trend: net > 0 ? 'credit' : net < 0 ? 'owed' : 'settled',
      trendLabel: net > 0 ? 'In Our Favor' : net < 0 ? 'We Owe' : 'Settled',
    },
  };
}

function SoaSectionTable({ section, variant }) {
  if (!section) return null;
  const labels = section.labels || {};
  const blocks = section.blocks || [];
  const pct = collectionPct(section);
  const active = sectionHasActivity(section);
  const isReceivable = variant === 'receivable';

  return (
    <div className={styles.cfSection}>
      <div className={`${styles.cfSectionHead} ${isReceivable ? styles.cfSectionHeadReceivable : styles.cfSectionHeadPayable}`}>
        <div className={styles.cfSectionTitleWrap}>
          <div className={`${styles.sectionIco} ${isReceivable ? styles.sectionIcoTeal : styles.sectionIcoOrange}`}>
            {isReceivable ? (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M12 3v12" />
                <path d="M7 10l5 5 5-5" />
                <path d="M4 19h16" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M12 21V9" />
                <path d="M17 14l-5-5-5 5" />
                <path d="M4 5h16" />
              </svg>
            )}
          </div>
          <div>
            <div className={styles.cfSectionTitle}>{isReceivable ? 'Receivables' : 'Payables'}</div>
            <div className={styles.cfSectionSub}>
              {isReceivable ? 'Money owed to us for this voyage' : 'Money owed by us for this voyage'}
            </div>
          </div>
        </div>
        {active ? (
          <div className={styles.cfProgressWrap}>
            <div className={styles.cfProgress}>
              <div
                className={`${styles.cfProgressFill} ${isReceivable ? styles.cfProgressFillReceivable : styles.cfProgressFillPayable}`}
                style={{ width: `${pct}%` }}
              />
            </div>
            <span className={styles.cfProgressLabel}>
              {pct}% {isReceivable ? 'Collected' : 'Paid'}
            </span>
          </div>
        ) : (
          <span className={styles.cfNoflow}>
            {isReceivable ? 'No collections yet' : 'No obligations raised yet'}
          </span>
        )}
      </div>

      <div className={styles.tableWrap}>
        <table className={styles.cfTable}>
          <thead>
            <tr>
              <th>Description</th>
              <th>Basis / Rate</th>
              <th className={styles.num}>{labels.estimated || 'Estimated (USD)'}</th>
              <th className={styles.num}>{labels.colB || (isReceivable ? 'Invoiced (USD)' : 'PO Made (USD)')}</th>
              <th className={styles.num}>{labels.colC || (isReceivable ? 'Received (USD)' : 'Paid (USD)')}</th>
              <th className={styles.num}>{labels.balance || 'Balance (USD)'}</th>
            </tr>
          </thead>
          <tbody>
            {blocks.map((block) => {
              const rows = block.rows || [];
              const dataRows = rows.filter((r) => !r.isHeader);
              const onlyEmpty = dataRows.length === 0;

              return (
                <React.Fragment key={block.key}>
                  {rows.map((row, index) => {
                    if (row.isHeader) {
                      return (
                        <tr key={`${block.key}-h-${index}`} className={styles.grpRow}>
                          <td colSpan={6}>{row.title}</td>
                        </tr>
                      );
                    }
                    const mapped = mapLineRow(row);
                    return (
                      <tr
                        key={`${block.key}-r-${index}`}
                        className={mapped.type === 'subtotal' ? styles.cfSubRow : undefined}
                      >
                        <td className={styles.desc}>{mapped.description}</td>
                        <td className={styles.basis}>{mapped.basis || ''}</td>
                        <td className={styles.num}>{formatCell(mapped.estimated)}</td>
                        <td className={styles.num}>{formatCell(mapped.colB)}</td>
                        <td className={styles.num}>{formatCell(mapped.colC)}</td>
                        <td className={styles.num}>
                          {mapped.balance || mapped.type === 'subtotal' ? (
                            <BalanceFlag balance={mapped.balance || '0.00'} balanceRed={mapped.balanceRed} />
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {onlyEmpty ? (
                    <tr className={styles.cfEmptyRow}>
                      <td colSpan={6}>No entries recorded</td>
                    </tr>
                  ) : null}
                </React.Fragment>
              );
            })}
            <tr className={styles.cfTotalRow}>
              <td className={styles.totLabel} colSpan={2}>Total</td>
              <td className={styles.num}>{formatCell(section.totals?.estimated)}</td>
              <td className={styles.num}>{formatCell(section.totals?.colB)}</td>
              <td className={styles.num}>{formatCell(section.totals?.colC)}</td>
              <td className={styles.num}>
                <BalanceFlag
                  balance={section.totals?.balance || '0.00'}
                  balanceRed
                  withLabel
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * Voyage Cashflow (Statement of Accounts) for Spot Ops (legacy soa_report.php)
 * and TC Ops. `profile` names a CONTRACT_FINANCE_PROFILES entry.
 */
export default function OpsVcSoaReportPage({ profile: profileKey }) {
  const profile = CONTRACT_FINANCE_PROFILES[profileKey];
  const [searchParams] = useSearchParams();
  const comId = searchParams.get('comid') || searchParams.get('comId') || '';
  const page = searchParams.get('page') || '1';
  const voyageNoParam = searchParams.get('voyage_no')
    || searchParams.get('voyageNo')
    || '';

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState('');

  const backHref = useMemo(() => {
    const path = profile.backPaths[Number(page)] || profile.backPaths[1];
    return appPath(path);
  }, [profile, page]);

  const financeHref = useMemo(() => {
    if (!comId) return '';
    const params = new URLSearchParams();
    params.set('comid', comId);
    params.set('page', String(page || '1'));
    const voyageNo = voyageNoParam || data?.voyageNo || '';
    if (voyageNo) params.set('voyage_no', voyageNo);
    return appPath(`${profile.financeRoute}?${params.toString()}`);
  }, [profile, comId, page, voyageNoParam, data?.voyageNo]);

  const pdf = useMemo(() => (comId ? profile.soaPdf(comId) : null), [profile, comId]);
  const handlePdfDownload = useCallback(async () => {
    setPdfBusy(true);
    setPdfError('');
    try {
      await pdf.download();
    } catch (err) {
      setPdfError(err.message || 'Failed to generate Voyage Cashflow PDF.');
    } finally {
      setPdfBusy(false);
    }
  }, [pdf]);

  const kpis = useMemo(
    () => (data ? buildKpis(data.receivables, data.payables) : null),
    [data],
  );

  const worksheetHref = useMemo(() => {
    if (!comId || !data?.costSheetId) return '';
    return appPath(
      `${profile.worksheetRoute}?comid=${encodeURIComponent(comId)}&cost_sheet_id=${encodeURIComponent(data.costSheetId)}&page=${encodeURIComponent(page || '1')}`,
    );
  }, [profile, comId, data?.costSheetId, page]);

  const contractType = profile.contractTypeLabel(data);
  const cashflowCrumb = contractType ? `${contractType} Cashflow` : 'Cashflow';

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!comId) {
        setError('COMID is required.');
        setData(null);
        setLoading(false);
        return;
      }
      setLoading(true);
      setError('');
      try {
        const result = await profile.fetchSoaReport(comId);
        if (!cancelled) setData(result);
      } catch (err) {
        if (!cancelled) {
          setData(null);
          setError(err.message || 'Failed to load Voyage Cashflow report.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [profile, comId]);

  return (
    <div className={`zafira-page ${styles.page}`}>
      <VoyageOpsHeading
        title="Voyage Cashflow"
        contractType={contractType}
        voyageNo={data?.voyageNo || voyageNoParam || ''}
        vesselName={data?.vesselName || ''}
        worksheetHref={worksheetHref}
        breadcrumbs={profile.cashflowBreadcrumbs}
        currentPage={cashflowCrumb}
      />
      <OpsVcSoaReportHeaderActions
        backHref={backHref}
        financeHref={financeHref}
        comId={comId}
        pdfHref={pdf?.href || ''}
        onPdf={pdf?.download ? handlePdfDownload : undefined}
        pdfBusy={pdfBusy}
        disabled={loading}
      />
      {loading ? <LoadingOverlay active label="Loading Voyage Cashflow…" /> : null}
      {error ? <div className={styles.error}>{error}</div> : null}
      {pdfError ? <div className={styles.error}>{pdfError}</div> : null}

      {data ? (
        <>
          {kpis ? (
            <div className={styles.cfKpiGrid}>
              <div className={`${styles.cfKpi} ${styles.cfKpiReceivable}`}>
                <div className={styles.cfKpiLabel}>
                  <span className={styles.cfKpiIco}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <path d="M12 4v16" />
                      <path d="M17 15l-5 5-5-5" />
                    </svg>
                  </span>
                  Receivables Balance
                </div>
                <div className={styles.cfKpiValue}>{formatUsd(kpis.receivables.value)}</div>
                <div className={styles.cfKpiSub}>{kpis.receivables.sub}</div>
                <TrendBadge kind={kpis.receivables.trend} label={kpis.receivables.trendLabel} />
              </div>

              <div className={`${styles.cfKpi} ${styles.cfKpiPayable}`}>
                <div className={styles.cfKpiLabel}>
                  <span className={styles.cfKpiIco}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <path d="M12 20V4" />
                      <path d="M7 9l5-5 5 5" />
                    </svg>
                  </span>
                  Payables Balance
                </div>
                <div className={styles.cfKpiValue}>{formatUsd(kpis.payables.value)}</div>
                <div className={styles.cfKpiSub}>{kpis.payables.sub}</div>
                <TrendBadge kind={kpis.payables.trend} label={kpis.payables.trendLabel} />
              </div>

              <div className={`${styles.cfKpi} ${styles.cfKpiNet}`}>
                <div className={styles.cfKpiLabel}>
                  <span className={styles.cfKpiIco}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <path d="M4 15l5-5 4 4 7-8" />
                      <path d="M15 6h5v5" />
                    </svg>
                  </span>
                  Net Position
                </div>
                <div className={styles.cfKpiValue}>{formatUsd(kpis.net.value)}</div>
                <div className={styles.cfKpiSub}>{kpis.net.sub}</div>
                <TrendBadge kind={kpis.net.trend} label={kpis.net.trendLabel} />
              </div>
            </div>
          ) : null}

          <SoaSectionTable section={data.receivables} variant="receivable" />
          <SoaSectionTable section={data.payables} variant="payable" />
        </>
      ) : null}

      {!loading && !error && !data ? (
        <div className={styles.empty}>No Voyage Cashflow data available.</div>
      ) : null}
    </div>
  );
}
