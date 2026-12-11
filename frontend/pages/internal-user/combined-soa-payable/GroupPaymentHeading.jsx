import React, { useLayoutEffect } from 'react';
import { StatusBadge } from '@bainbridge/shared-ui';
import { usePageHeaderHeading } from '../PageHeaderContext.jsx';
import styles from './CombinedSoaPayablePage.module.css';

const GROUP_PAYMENTS_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="M3 10h18M8 15h3" />
  </svg>
);

const STATUS_LABELS = [
  'Submit to Edit',
  'Level 1 Approval Pending',
  'Sent for Review To Creator',
  'Level 2 Approval Pending',
  'Sent for Review To Approver 1',
  'Pending for Payment',
  'Paid',
];

export function GroupPaymentStatus({ status, label }) {
  const code = status == null || status === '' ? -1 : Number(status);
  const variant = code === 6 ? 'success' : 'neutral';
  const className = code === 1 || code === 3 ? styles.statusPending
    : code >= 0 && code <= 5 ? styles.statusReview : undefined;
  return <StatusBadge variant={variant} className={[styles.statusBadge, className].filter(Boolean).join(' ')}>{label || STATUS_LABELS[code] || '—'}</StatusBadge>;
}

export default function GroupPaymentHeading({ title, soaNo, status, statusLabel, vendor, icon = GROUP_PAYMENTS_ICON }) {
  const setHeading = usePageHeaderHeading();

  useLayoutEffect(() => {
    setHeading({
      title: soaNo || title,
      currentPage: soaNo || undefined,
      icon,
      titleExtra: soaNo ? (
        <span className={styles.detailHeading}>
          <GroupPaymentStatus status={status} label={statusLabel} />
          {vendor ? <span className={styles.headingVendor}>{vendor}</span> : null}
        </span>
      ) : null,
    });
    return () => setHeading(null);
  }, [setHeading, title, soaNo, status, statusLabel, vendor, icon]);

  return null;
}
