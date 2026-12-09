import React from 'react';
import { Button, HeaderFilterControls } from '@bainbridge/shared-ui';
import PageHeaderActions from '../PageHeaderActions.jsx';
import styles from './TcPages.module.css';

function TcInRecapIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 8h13" />
      <path d="M12 4l4 4-4 4" />
      <path d="M21 16H8" />
      <path d="M12 20l-4-4 4-4" />
    </svg>
  );
}

export default function TcFormHeaderActions({
  listHref,
  disabled = false,
  onGeneratePdf,
  pdfLoading = false,
  showTcInRecap = false,
  onTcInRecap,
  /** TC Ops worksheet: "View TC In Hire Recap" on a read-only sheet. */
  tcInRecapLabel = 'Add TC In Hire Recap',
}) {
  return (
    <PageHeaderActions deps={[listHref, disabled, onGeneratePdf, pdfLoading, showTcInRecap, onTcInRecap, tcInRecapLabel]}>
      <HeaderFilterControls>
        {showTcInRecap ? (
          <button
            type="button"
            className={styles.tcInRecapBtn}
            title={tcInRecapLabel}
            onClick={onTcInRecap}
            disabled={disabled}
          >
            <TcInRecapIcon />
            {tcInRecapLabel}
          </button>
        ) : null}
        {onGeneratePdf ? (
          <Button
            variant="outline"
            label="PDF"
            icon="download"
            onClick={onGeneratePdf}
            disabled={disabled || pdfLoading}
            title={pdfLoading ? 'Generating PDF…' : 'Download PDF'}
            ariaLabel={pdfLoading ? 'Generating PDF…' : 'Download PDF'}
          />
        ) : null}
        {listHref ? (
          <Button variant="back" label="Back" href={listHref} disabled={disabled} />
        ) : null}
      </HeaderFilterControls>
    </PageHeaderActions>
  );
}
