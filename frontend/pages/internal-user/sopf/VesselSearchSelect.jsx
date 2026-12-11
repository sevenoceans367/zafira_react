import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { searchVessels } from '../../../services/estimateDetail.js';
import {
  filterVesselList,
  normalizeVesselSearchTerm,
  showsPickedVessel,
  vesselListFilterTerm,
} from './vesselPickerModel.js';
import styles from './VesselSearchSelect.module.css';

function vesselRecordId(vessel) {
  if (!vessel) return '';
  const raw = vessel.id ?? vessel.vesselImoId ?? vessel.vessel_imo_id;
  const id = String(raw ?? '').trim();
  if (!id || id === 'undefined' || id === 'null') return '';
  return id;
}

/**
 * businessType (estimate form only): clicking the field lists every vessel of that business type,
 * like the Legacy Vessel <select> (getVesselTypeListMemberWise), and typing filters that list.
 * Typed text with no match in the list falls back to the server search (DB, then NavAPI).
 * Without businessType the field searches only after 2 typed characters, as before.
 */
export default function VesselSearchSelect({
  value,
  label,
  onSelect,
  required = false,
  businessType,
}) {
  const listAll = businessType != null && String(businessType).trim() !== '';
  const [query, setQuery] = useState(label || '');
  const [results, setResults] = useState([]);
  const [vesselList, setVesselList] = useState(null);
  const [listLoading, setListLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [menuStyle, setMenuStyle] = useState(null);
  const wrapRef = useRef(null);
  const menuRef = useRef(null);
  const inputRef = useRef(null);
  const skipSearchRef = useRef(false);
  const listLoadingRef = useRef(false);
  const justPickedRef = useRef(false);
  const keepSelectionRef = useRef(false);
  const resultsRef = useRef([]);

  // Full list filtered by the typed text; null until loaded (or when not listing all).
  const listMatches = listAll && vesselList
    ? filterVesselList(vesselList, vesselListFilterTerm(query, value, label))
    : null;
  const listMatchCount = listMatches ? listMatches.length : -1;
  const shownRows = listMatchCount > 0 ? listMatches : results;
  resultsRef.current = shownRows;

  useEffect(() => {
    setQuery(label || '');
  }, [label, value]);

  useEffect(() => {
    setVesselList(null);
  }, [businessType]);

  const openVesselList = async () => {
    setOpen(true);
    if (!listAll || vesselList || listLoadingRef.current) return;
    listLoadingRef.current = true;
    setListLoading(true);
    try {
      const rows = await searchVessels('', { businessType });
      setVesselList(Array.isArray(rows) ? rows : []);
      setError('');
    } catch (err) {
      setError(err.message || 'Failed to load vessels.');
    } finally {
      listLoadingRef.current = false;
      setListLoading(false);
    }
  };

  useLayoutEffect(() => {
    if (!open) {
      setMenuStyle(null);
      return undefined;
    }

    const updatePosition = () => {
      const rect = wrapRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.max(rect.width, 260);
      const maxHeight = 260;
      const spaceBelow = window.innerHeight - rect.bottom - 8;
      const openUp = spaceBelow < 140 && rect.top > spaceBelow;
      setMenuStyle({
        position: 'fixed',
        top: openUp ? undefined : rect.bottom + 4,
        bottom: openUp ? window.innerHeight - rect.top + 4 : undefined,
        left: Math.min(rect.left, window.innerWidth - width - 8),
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
  }, [open, shownRows.length, loading, listLoading]);

  useEffect(() => {
    if (!open) return undefined;

    const handleClickOutside = (event) => {
      const inWrap = wrapRef.current?.contains(event.target);
      const inMenu = menuRef.current?.contains(event.target);
      if (!inWrap && !inMenu) setOpen(false);
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      setResults([]);
      setError('');
      return undefined;
    }

    // Don't re-query while the field still shows the already-selected vessel.
    if (showsPickedVessel(term, value, label)) {
      return undefined;
    }
    if (skipSearchRef.current) {
      skipSearchRef.current = false;
      return undefined;
    }

    const searchTerm = normalizeVesselSearchTerm(term);
    if (searchTerm.length < 2) {
      setResults([]);
      return undefined;
    }
    // The loaded vessel list already has matches: it is filtered in place, no server search.
    if (listMatchCount > 0) {
      setResults([]);
      setError('');
      return undefined;
    }

    setPending(true);
    const timer = setTimeout(async () => {
      setPending(false);
      setLoading(true);
      setError('');
      try {
        const rows = await searchVessels(searchTerm);
        setResults(Array.isArray(rows) ? rows : []);
        setOpen(true);
      } catch (err) {
        setResults([]);
        setError(err.message || 'Failed to search vessels.');
        setOpen(true);
      } finally {
        setLoading(false);
      }
    }, 800);

    return () => {
      clearTimeout(timer);
      setPending(false);
    };
  }, [query, value, label, listMatchCount]);

  const handlePick = (vessel) => {
    const display = vessel.vesselName || vessel.name || '';
    skipSearchRef.current = true;
    justPickedRef.current = true;
    setQuery(display);
    setResults([]);
    setOpen(false);
    onSelect?.({
      ...vessel,
      id: vesselRecordId(vessel) || vessel.id,
    });
  };

  const commitTypedMatch = () => {
    // A vessel was just picked from the menu; the parent may not have stored it yet.
    if (value || justPickedRef.current) return false;
    const term = query.trim().toLowerCase();
    if (!term) return false;
    const rows = resultsRef.current || [];
    const exact = rows.filter((row) => {
      const name = String(row.vesselName || '').trim().toLowerCase();
      const display = String(row.name || '').trim().toLowerCase();
      const imo = String(row.imoNo || '').trim().toLowerCase();
      const id = vesselRecordId(row).toLowerCase();
      return name === term
        || display === term
        || imo === term
        || id === term
        || display.startsWith(`${term}(`);
    });
    const match = exact[0] || (rows.length === 1 ? rows[0] : null);
    if (!match || !vesselRecordId(match)) return false;
    handlePick(match);
    return true;
  };

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    if (!required) {
      el.setCustomValidity('');
      return;
    }
    if (value) {
      el.setCustomValidity('');
    } else if (query.trim()) {
      el.setCustomValidity('Please select a vessel from the list.');
    } else {
      el.setCustomValidity('Vessel is required.');
    }
  }, [required, value, query]);

  // With the list open, a typed search that is still waiting shows as searching, not "No vessels found".
  const busy = listMatchCount > 0 ? false : (loading || (listAll && pending) || listLoading);
  const showMenu = open && menuStyle && (
    busy || error || shownRows.length > 0 || query.trim().length >= 2 || (listAll && vesselList)
  );

  return (
    <div className={styles.wrap} ref={wrapRef} data-estimate-field-wrap="vesselName">
      <input
        ref={inputRef}
        id="vesselName"
        type="text"
        value={query}
        placeholder="Search vessel name or IMO"
        autoComplete="off"
        onChange={(event) => {
          setQuery(event.target.value);
          justPickedRef.current = false;
          if (listAll) setOpen(true);
          if (!event.target.value.trim()) {
            onSelect?.(null);
          }
        }}
        onFocus={(event) => {
          if (listAll) {
            // Typing replaces the picked vessel's name instead of appending to it.
            event.target.select();
            keepSelectionRef.current = true;
            openVesselList();
            return;
          }
          if (results.length || query.trim().length >= 2) setOpen(true);
        }}
        onMouseUp={(event) => {
          // The mouse-up of the focusing click would otherwise drop the selection.
          if (keepSelectionRef.current) event.preventDefault();
          keepSelectionRef.current = false;
        }}
        onClick={() => {
          if (listAll && !open) openVesselList();
        }}
        onBlur={() => {
          keepSelectionRef.current = false;
          window.setTimeout(() => {
            if (wrapRef.current?.contains(document.activeElement)) return;
            if (menuRef.current?.contains(document.activeElement)) return;
            commitTypedMatch();
            setOpen(false);
          }, 150);
        }}
      />
      {showMenu
        ? createPortal(
          <ul
            ref={menuRef}
            className={styles.dropdownFixed}
            style={menuStyle}
            role="listbox"
          >
            {busy ? <li className={styles.empty}>Searching…</li> : null}
            {!busy && error ? <li className={styles.empty}>{error}</li> : null}
            {!busy && !error && shownRows.length === 0 ? (
              <li className={styles.empty}>No vessels found</li>
            ) : null}
            {!busy && !error
              ? shownRows.map((vessel) => (
                <li key={vesselRecordId(vessel) || vessel.name || vessel.vesselName}>
                  <button
                    type="button"
                    className={styles.option}
                    role="option"
                    aria-selected={String(value) === vesselRecordId(vessel)}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => handlePick(vessel)}
                  >
                    {vessel.name || vessel.vesselName}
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
