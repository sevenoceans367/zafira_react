import React, { useCallback, useEffect, useRef } from 'react';
import { Button, HeaderFilterControls, PageHeaderSearch } from '@bainbridge/shared-ui';
import PageHeaderActions from '../PageHeaderActions.jsx';

/**
 * Reports page-header: search + Generate Excel / PDF (PDF is icon-only download).
 */
export default function ReportsHeaderActions({
  search = '',
  onSearchChange,
  searchPlaceholder = 'Search',
  onExcel = null,
  onPdf = null,
  excelDisabled = false,
  pdfDisabled = false,
  pdfLoading = false,
}) {
  const searchRef = useRef(null);

  // PageHeaderActions re-publishes these buttons only when a dep changes, and a new onExcel/onPdf
  // closure does not change the dep key. Searching again (same search text, new rows) therefore
  // left the header calling the closure over the previous rows. Call the latest handlers by ref.
  const exportHandlersRef = useRef({ onExcel, onPdf });
  exportHandlersRef.current = { onExcel, onPdf };
  const handleExcel = useCallback((event) => exportHandlersRef.current.onExcel?.(event), []);
  const handlePdf = useCallback((event) => exportHandlersRef.current.onPdf?.(event), []);

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      const tag = event.target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || event.target?.isContentEditable) {
        return;
      }
      event.preventDefault();
      searchRef.current?.focus();
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <PageHeaderActions
      deps={[
        search,
        onSearchChange,
        searchPlaceholder,
        onExcel,
        onPdf,
        excelDisabled,
        pdfDisabled,
        pdfLoading,
      ]}
    >
      <HeaderFilterControls>
        <PageHeaderSearch
          ref={searchRef}
          value={search}
          onChange={onSearchChange}
          placeholder={searchPlaceholder}
        />
        {onExcel ? (
          <Button
            type="button"
            variant="outline"
            label="Generate Excel"
            icon="download"
            onClick={handleExcel}
            disabled={excelDisabled}
          />
        ) : null}
        {onPdf ? (
          <Button
            type="button"
            variant="outline"
            label={pdfLoading ? 'Generating PDF…' : 'Generate PDF'}
            icon="download"
            onClick={handlePdf}
            disabled={pdfDisabled || pdfLoading}
          />
        ) : null}
      </HeaderFilterControls>
    </PageHeaderActions>
  );
}
