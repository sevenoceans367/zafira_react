import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, EditRecapIcon, LoadingOverlay, useConfirm } from '@bainbridge/shared-ui';
import useDebouncedValue from '../../../hooks/useDebouncedValue.js';
import useTimedFlash, { useFlashState } from '../../../hooks/useTimedFlash.js';
import { groupPaymentsAddAppPath } from '../../../constants/combinedSoaPayablePageHeaders.js';
import {
  fetchGroupPayments,
  reopenGroupPayment,
} from '../../../services/combinedSoaPayable.js';
import SopfPagination from '../sopf/SopfPagination.jsx';
import ScrollableTable, { DEFAULT_PAGE_SIZE } from '../sopf/ScrollableTable.jsx';
import CombinedSoaPayableHeaderActions from './CombinedSoaPayableHeaderActions.jsx';
import GroupPaymentHeading, { GroupPaymentStatus } from './GroupPaymentHeading.jsx';
import { yearOptions } from './groupPaymentForm.js';
import styles from './CombinedSoaPayablePage.module.css';

const CREATED = { type: 'success', text: 'Group payment added successfully.' };

function tradeFilter(value) {
  return value === 'spot' || value === 'tc' ? value : 'all';
}

export default function CombinedSoaPayablePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const confirm = useConfirm();
  const contractType = tradeFilter(searchParams.get('contractType'));
  const year = searchParams.get('year') || 'all';
  const [searchInput, setSearchInput] = useState('');
  const search = useDebouncedValue(searchInput, 300);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const filterKey = JSON.stringify([contractType, year, search, pageSize]);
  const [pagination, setPagination] = useState({ filterKey, page: 1 });
  const page = pagination.filterKey === filterKey ? pagination.page : 1;
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [notice, setNotice] = useFlashState();
  const [reopening, setReopening] = useState(false);
  const [revision, setRevision] = useState(0);
  const created = useTimedFlash(searchParams.get('msg') === '0' ? CREATED : null, {
    onDismiss: () => updateQuery('msg', ''),
  });
  const flash = notice || created;

  const updateQuery = (name, value) => {
    const next = new URLSearchParams(searchParams);
    if (!value || value === 'all') next.delete(name);
    else next.set(name, value);
    setSearchParams(next, { replace: true });
  };

  useEffect(() => {
    setPagination((current) => current.filterKey === filterKey ? current : { filterKey, page: 1 });
  }, [filterKey]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setListError('');
    fetchGroupPayments(contractType, {
      search,
      year: year === 'all' ? '' : year,
      page,
      pageSize,
    }, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setResult(data);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setResult(null);
        setListError(error.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [contractType, search, year, page, pageSize, revision]);

  const handleReopen = async (row) => {
    const approved = await confirm({
      title: 'Reopen group payment',
      message: 'Reopen ' + row.soaNo + ' for editing?',
      confirmLabel: 'Open',
      cancelLabel: 'Cancel',
    });
    if (!approved) return;

    setReopening(true);
    updateQuery('msg', '');
    try {
      await reopenGroupPayment(row.variant, row.soaId);
      setNotice({ type: 'success', text: row.soaNo + ' reopened for editing.' });
      setRevision((current) => current + 1);
    } catch (error) {
      setNotice({ type: 'error', text: error.message });
    } finally {
      setReopening(false);
    }
  };

  const rows = result?.records || [];
  const years = yearOptions(result?.years);

  return (
    <>
      <GroupPaymentHeading title="Group Payments" />
      <CombinedSoaPayableHeaderActions
        search={searchInput}
        onSearchChange={setSearchInput}
        contractType={contractType}
        onContractTypeChange={(value) => updateQuery('contractType', value)}
        year={year}
        onYearChange={(value) => updateQuery('year', value)}
        yearOptions={years}
        canCreate={result?.canCreate === true}
        addPath={groupPaymentsAddAppPath({ contractType, year })}
      />

      <div className={`zafira-page ${styles.page}`} aria-busy={loading || reopening}>
        <LoadingOverlay active={loading || reopening} label={reopening ? 'Reopening payment…' : 'Loading Group Payments…'} />
        {flash ? (
          <div className={flash.type === 'success' ? styles.flashSuccess : styles.flashError} role={flash.type === 'error' ? 'alert' : 'status'}>
            {flash.text}
            <button
              type="button"
              className={styles.flashClose}
              aria-label="Dismiss message"
              onClick={() => {
                setNotice(null);
                updateQuery('msg', '');
              }}
            >
              ×
            </button>
          </div>
        ) : null}
        {listError ? <div className={styles.error} role="alert">{listError}</div> : null}

        <ScrollableTable
          pageSize={pageSize}
          onPageSizeChange={setPageSize}
          footer={(
            <SopfPagination
              page={page}
              pageSize={pageSize}
              total={result?.recordsTotal || 0}
              onPageChange={(next) => setPagination({ filterKey, page: next })}
            />
          )}
        >
          <table className={styles.table}>
            <thead>
              <tr>
                <th>#</th>
                <th>SOA No.</th>
                <th>Trade Type</th>
                <th>Date</th>
                <th>Voyage Numbers</th>
                <th>Vendor</th>
                <th>Amount</th>
                <th>PIC</th>
                <th>Status</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {!rows.length && !loading && !listError ? (
                <tr><td colSpan={10} className={styles.emptyCell}>No group payments for the selected filters.</td></tr>
              ) : null}
              {rows.map((row, index) => (
                <tr key={row.variant + '-' + row.soaId}>
                  <td>{(page - 1) * pageSize + index + 1}</td>
                  <td>{row.soaNo || '—'}</td>
                  <td>
                    <span className={`${styles.tradeChip} ${row.variant === 'tc' ? styles.tradeTc : styles.tradeSpot}`}>
                      {row.variant === 'tc' ? 'TC' : 'Spot'}
                    </span>
                  </td>
                  <td>{row.soaDate || '—'}</td>
                  <td className={styles.voyageCell}>{row.voyageNumbers || '—'}</td>
                  <td className={styles.vendorCell}>{row.vendor || '—'}</td>
                  <td className={styles.amountCell}>{row.soaAmount || '0'}</td>
                  <td>{row.creator || '—'}</td>
                  <td><GroupPaymentStatus status={row.statusCode ?? row.status} label={row.statusLabel} /></td>
                  <td>
                    <div className={styles.detailsActions}>
                      <Link
                        to={row.detailPath}
                        className={styles.editIcon}
                        aria-label={'View or edit ' + row.soaNo}
                        title="View or edit details"
                      >
                        <EditRecapIcon size={13} />
                      </Link>
                      {row.canReopen ? (
                        <Button size="sm" variant="outline" label="Open" onClick={() => handleReopen(row)} disabled={reopening} />
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollableTable>
      </div>
    </>
  );
}
