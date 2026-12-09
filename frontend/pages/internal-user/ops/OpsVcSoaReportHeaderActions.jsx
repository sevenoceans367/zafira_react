import React from 'react';
import { Link } from 'react-router-dom';
import { Button, HeaderFilterControls } from '@bainbridge/shared-ui';
import PageHeaderActions from '../PageHeaderActions.jsx';
import styles from './OpsVcSoaReportPage.module.css';

/**
 * PDF + Back + Go to Contract Finance (mirrors Contract Finance → Voyage Cashflow).
 * The PDF button opens pdfHref, or calls onPdf when the PDF is a download.
 */
export default function OpsVcSoaReportHeaderActions({
  backHref,
  financeHref,
  comId,
  pdfHref = '',
  onPdf,
  pdfBusy = false,
  disabled = false,
}) {
  const pdfTarget = pdfHref
    ? { href: pdfHref, target: '_blank', rel: 'noopener noreferrer' }
    : { onClick: onPdf };

  return (
    <PageHeaderActions deps={[backHref, financeHref, comId, disabled, pdfHref, pdfBusy]}>
      <HeaderFilterControls>
        {pdfHref || onPdf ? (
          <Button
            variant="outline"
            label={pdfBusy ? 'Generating...' : 'PDF'}
            icon="download"
            {...pdfTarget}
            disabled={disabled || pdfBusy}
            title="Download PDF"
            ariaLabel="Download PDF"
          />
        ) : null}
        <Button variant="back" label="Back" href={backHref} disabled={disabled} />
        {financeHref ? (
          <Link to={financeHref} className={styles.crossNavBtn} aria-disabled={disabled || undefined}>
            Go to Contract Finance
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 12h13" />
              <path d="M13 6l6 6-6 6" />
            </svg>
          </Link>
        ) : null}
      </HeaderFilterControls>
    </PageHeaderActions>
  );
}
