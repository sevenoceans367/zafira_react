import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { searchPeriodContractPorts } from '../../../services/periodContracts.js';
import styles from './PortSearchSelect.module.css';

export default function PortSearchSelect({
  value,
  label,
  onChange,
  required = false,
  placeholder = 'Search port…',
  id,
  /** Show × to clear the selected port (default true). */
  clearable = true,
  /** Optional async (query) => [{ id, name }] — defaults to period-contract local search */
  searchPorts,
  /** Clicking the empty box lists searchPorts('') (a first page of ports) before anything is typed. */
  listOnFocus = false,
}) {
  const [query, setQuery] = useState(label || '');
  const [results, setResults] = useState([]);
  const [firstPage, setFirstPage] = useState(null);
  const [firstPageLoading, setFirstPageLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState(false);
  const [menuStyle, setMenuStyle] = useState(null);
  const wrapRef = useRef(null);
  const menuRef = useRef(null);
  const firstPageLoadingRef = useRef(false);
  const stateRef = useRef({ query: label || '', label, value, onChange });
  const searchFn = searchPorts || searchPeriodContractPorts;
  const browsing = listOnFocus && !query.trim();
  const shownRows = browsing ? (firstPage || []) : results;

  stateRef.current = { query, label, value, onChange };

  useEffect(() => {
    setQuery(label || '');
  }, [label, value]);

  // When a port id is loaded without a display name (e.g. replicate/edit), resolve the label.
  useEffect(() => {
    const portId = String(value || '').trim();
    const hasLabel = Boolean(String(label || '').trim());
    if (!portId || hasLabel) return undefined;

    let cancelled = false;
    (async () => {
      try {
        const rows = await searchFn(portId);
        if (cancelled) return;
        const match = (Array.isArray(rows) ? rows : []).find(
          (row) => String(row.id) === portId,
        ) || (Array.isArray(rows) ? rows[0] : null);
        if (match?.name) {
          setQuery(match.name);
          // Persist name into parent form when available (replicate/edit payloads).
          stateRef.current.onChange?.(portId, match.name);
        }
      } catch {
        // Keep empty label; user can re-select.
      }
    })();

    return () => { cancelled = true; };
  }, [value, label, searchFn]);

  const openFirstPage = async () => {
    setOpen(true);
    if (firstPage || firstPageLoadingRef.current) return;
    firstPageLoadingRef.current = true;
    setFirstPageLoading(true);
    try {
      const rows = await searchFn('');
      setFirstPage(Array.isArray(rows) ? rows : []);
    } catch {
      // Leave the page unloaded so the next click retries; typing still searches.
    } finally {
      firstPageLoadingRef.current = false;
      setFirstPageLoading(false);
    }
  };

  const dismissWithoutSelection = () => {
    const {
      query: currentQuery,
      label: committedLabel,
      value: committedValue,
      onChange: notify,
    } = stateRef.current;
    const committed = String(committedLabel || '').trim();
    const current = String(currentQuery || '').trim();
    setOpen(false);
    setResults([]);
    if (current === committed) return;
    // Typed/search text without a port pick — discard it.
    if (committedValue && committed) {
      setQuery(committed);
      return;
    }
    setQuery('');
    if (committedValue || current) notify?.('', '');
  };

  useLayoutEffect(() => {
    if (!open) {
      setMenuStyle(null);
      return undefined;
    }

    const updatePosition = () => {
      const rect = wrapRef.current?.getBoundingClientRect();
      if (!rect) return;
      const maxWidth = Math.max(16, window.innerWidth - 16);
      const width = Math.min(Math.max(rect.width, 220), maxWidth);
      const maxHeight = 220;
      const spaceBelow = window.innerHeight - rect.bottom - 8;
      const openUp = spaceBelow < 120 && rect.top > spaceBelow;
      let left = rect.left;
      if (left + width > window.innerWidth - 8) {
        left = window.innerWidth - width - 8;
      }
      if (left < 8) left = 8;
      setMenuStyle({
        position: 'fixed',
        top: openUp ? undefined : rect.bottom + 4,
        bottom: openUp ? window.innerHeight - rect.top + 4 : undefined,
        left,
        width,
        maxHeight,
        zIndex: 10050,
      });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, shownRows.length, loading, firstPageLoading]);

  useEffect(() => {
    if (!open) return undefined;

    const handleClickOutside = (event) => {
      const inWrap = wrapRef.current?.contains(event.target);
      const inMenu = menuRef.current?.contains(event.target);
      if (!inWrap && !inMenu) dismissWithoutSelection();
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 1) {
      setResults([]);
      return undefined;
    }

    // Don't re-query while the field still shows the already-selected port.
    if (value && label && term === String(label).trim()) {
      return undefined;
    }

    setPending(true);
    const timer = setTimeout(async () => {
      setPending(false);
      setLoading(true);
      try {
        const rows = await searchFn(term);
        setResults(Array.isArray(rows) ? rows : []);
        setOpen(true);
      } catch {
        setResults([]);
        setOpen(true);
      } finally {
        setLoading(false);
      }
    }, 250);

    return () => {
      clearTimeout(timer);
      setPending(false);
    };
  }, [query, value, label, searchFn]);

  const handleSelect = (port) => {
    onChange?.(port.id, port.name);
    setQuery(port.name);
    setResults([]);
    setOpen(false);
  };

  const handleClear = () => {
    setQuery('');
    setResults([]);
    setOpen(false);
    onChange?.('', '');
  };

  const showClear = clearable && !!(value || query);
  // With the list open, a typed search that is still waiting shows as searching, not "No ports found".
  const busy = browsing ? firstPageLoading : (loading || (listOnFocus && pending));
  const showMenu = open && menuStyle && (busy || shownRows.length > 0 || query.trim().length > 0 || browsing);

  return (
    <div className={styles.wrap} ref={wrapRef} data-estimate-field-wrap={id || undefined}>
      <input
        id={id}
        type="text"
        className={[styles.input, showClear ? styles.inputWithClear : ''].filter(Boolean).join(' ')}
        value={query}
        required={required}
        placeholder={placeholder}
        autoComplete="off"
        onChange={(event) => {
          setQuery(event.target.value);
          if (!event.target.value) onChange?.('', '');
          if (listOnFocus && !event.target.value.trim()) openFirstPage();
        }}
        onFocus={() => {
          if (listOnFocus && !query.trim()) {
            openFirstPage();
            return;
          }
          if (results.length || query.trim().length >= 1) setOpen(true);
        }}
        onClick={() => {
          if (listOnFocus && !open && !query.trim()) openFirstPage();
        }}
        onBlur={() => {
          // Tab/away without picking a port — same as click outside.
          window.setTimeout(() => {
            if (menuRef.current?.contains(document.activeElement)) return;
            if (wrapRef.current?.contains(document.activeElement)) return;
            dismissWithoutSelection();
          }, 0);
        }}
      />
      {showClear && !open ? (
        <button
          type="button"
          className={styles.clearBtn}
          onClick={handleClear}
          onMouseDown={(event) => event.preventDefault()}
          title="Clear port"
          aria-label="Clear port"
        >
          ×
        </button>
      ) : null}
      {showMenu
        ? createPortal(
          <ul
            ref={menuRef}
            className={styles.dropdownFixed}
            style={menuStyle}
            role="listbox"
          >
            {busy ? <li className={styles.hintItem}>Searching…</li> : null}
            {!busy && shownRows.length === 0 ? (
              <li className={styles.hintItem}>No ports found</li>
            ) : null}
            {!busy && browsing && shownRows.length > 0 ? (
              <li className={styles.hintItem}>
                Showing the first {shownRows.length} ports. Type to narrow the list.
              </li>
            ) : null}
            {!busy
              ? shownRows.map((port) => (
                <li key={port.id}>
                  <button
                    type="button"
                    onMouseDown={(event) => {
                      event.preventDefault();
                      handleSelect(port);
                    }}
                  >
                    {port.name}
                  </button>
                </li>
              ))
              : null}
          </ul>,
          document.body,
        )
        : null}
    </div>
  );
}
