import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import useTimedFlash from '../../../hooks/useTimedFlash.js';
import { useSearchParams } from 'react-router-dom';
import {
  CardSelect,
  DmyDateInput,
  LoadingOverlay,
  RowAddButton,
  RowDelButton,
  TextInput,
  useAlert,
} from '@bainbridge/shared-ui';
import { appPath } from '@bainbridge/shared-routing';
import PortSearchSelect from '../period-contract/PortSearchSelect.jsx';
import OpsVcBackHeaderActions from './OpsVcBackHeaderActions.jsx';
import { AGENCY_LETTER_PROFILES } from './agencyLetterProfiles.js';
import VoyageOpsHeading from './VoyageOpsHeading.jsx';
import { PortTabLabel } from './portTabLabel.jsx';
import OpsVcAgencyLetterPreviewModal from './OpsVcAgencyLetterPreviewModal.jsx';
import pageStyles from './OpsPages.module.css';
import styles from './OpsVcAgencyLetterPage.module.css';

const FLASH = {
  0: { type: 'success', text: 'Letter saved. Agent portal credentials are ready for this port.' },
  1: { type: 'error', text: 'Sorry! this agent is already exists for this port.' },
  3: { type: 'error', text: 'This letter has already been saved for this port.' },
};

const LETTER_TYPE_META = {
  pda: { label: 'PDA Request', color: 'orange' },
  nomination: { label: 'Agency Nomination', color: 'blue' },
  'agent-bunker': { label: 'Bunkers Stemmed', color: 'teal' },
  voyage: { label: 'Voyage Instructions', color: 'amber' },
  'master-bunker': { label: 'Bunkers Stemmed', color: 'teal' },
};

const DEFAULT_AGENT_LETTER_TEXT = 'Please quote ALL IN agency fee. In addition, please advise the usual port restrictions for this vessel type.';

const AGENT_LETTER_TYPES = [
  { id: 'pda', label: 'PDA Request', color: 'orange', pdfType: 'pda', nonTpOnly: true, hasPreview: true },
  { id: 'nomination', label: 'Agency Nomination', color: 'blue', pdfType: 'nomination', nonTpOnly: true, hasPreview: true },
  { id: 'agent-bunker', label: 'Bunkers Stemmed', color: 'teal', pdfType: 'agent-bunker', hasPreview: true },
];

const MASTER_LETTER_TYPES = [
  { id: 'voyage', label: 'Voyage Instructions', color: 'amber', pdfType: 'voyage', hasPreview: true },
  { id: 'master-bunker', label: 'Bunkers Stemmed', color: 'teal', pdfType: 'master-bunker', hasPreview: true },
];

function emptyBunker() {
  return { bunkerPort: '', grade: '', supplier: '', physical: '', quantity: '' };
}

function emptyEntity() {
  return { entity: '2', name: '', email: '' };
}

function lookupOptions(items, placeholder = '---Select from list---') {
  return [
    { id: '', name: placeholder },
    ...items.map((row) => ({ id: String(row.id), name: row.name })),
  ];
}

function todayDmy() {
  const now = new Date();
  const day = String(now.getDate()).padStart(2, '0');
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return `${day}-${month}-${now.getFullYear()}`;
}

/** 8-char agent portal password (letters + digits), matching Voyage Letters mockup. */
function generateAgentPassword(length = 8) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

/** Agent portal username: first 3 letters of agent name + "-" + DDMMYYYY (e.g. BAR-04092026). */
function generateAgentUsername(agentName, dateValue) {
  const letters = String(agentName || '').replace(/[^A-Za-z]/g, '').toUpperCase();
  const prefix = letters.slice(0, 3);
  if (!prefix) return '';

  let day = '';
  let month = '';
  let year = '';
  const raw = String(dateValue || '').trim();
  const dmy = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})/);
  if (dmy) {
    day = String(dmy[1]).padStart(2, '0');
    month = String(dmy[2]).padStart(2, '0');
    year = dmy[3].length === 4 ? dmy[3] : `20${dmy[3]}`;
  } else {
    const now = new Date();
    day = String(now.getDate()).padStart(2, '0');
    month = String(now.getMonth() + 1).padStart(2, '0');
    year = String(now.getFullYear());
  }
  return `${prefix}-${day}${month}${year}`;
}

function agentNameForUsername(agentName) {
  // "Barwil Agencies (CODE)" → use org name before parenthesis
  const text = String(agentName || '').trim();
  const beforeParen = text.split('(')[0].trim();
  return beforeParen || text;
}

function draftFromPort(port, form) {
  const letter = port.letter;
  const cargoDetails = letter?.cargoDetails || form.cargoDefault || '';
  const tolerance = letter?.tolerance || form.toleranceDefault || '';
  const hasAgent = Boolean(port.agentCode || letter?.vendorId);
  const existingPassword = String(letter?.password || '').trim();
  const existingUsername = String(letter?.username || '').trim();
  const date = letter?.date || todayDmy();
  const username = existingUsername
    || (hasAgent
      ? generateAgentUsername(agentNameForUsername(port.agentName), date) || port.defaultUsername || ''
      : '');
  return {
    genAgencyId: letter?.genAgencyId || '',
    date,
    qty: letter?.qty != null && letter.qty !== '' ? String(letter.qty) : String(port.qty || ''),
    countryId: letter?.countryId || '',
    username,
    password: existingPassword || (hasAgent ? generateAgentPassword() : ''),
    etaDate1: letter?.etaDate1 || port.etaNoon || port.etaFixture || '',
    masterName: letter?.masterName || form.mastersNameDefault || '',
    cargoDetails,
    tolerance,
    shipOwner: letter?.shipOwner || '',
    etaDate: letter?.etaDate || '',
    bunkerSurveyor: letter?.bunkerSurveyor || '',
    bunkerSurveyorCom: letter?.bunkerSurveyorCom || '',
    entities: (port.entities?.length ? port.entities : [emptyEntity()]).map((row) => ({ ...row })),
    bunkers: (port.bunkers?.length ? port.bunkers : [emptyBunker()]).map((row) => ({ ...row })),
    agentLetterType: 'pda',
    masterLetterType: 'voyage',
    agentLetterText: DEFAULT_AGENT_LETTER_TEXT,
    masterLetterText: [cargoDetails, tolerance ? `Tolerance / Terms: ${tolerance}` : '']
      .filter(Boolean)
      .join('\n\n') || cargoDetails,
  };
}

function PortTypeIcon({ portType }) {
  if (portType === 'TC') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <circle cx="12" cy="5" r="3" />
        <path d="M12 22V8" />
        <path d="M5 12H2a10 10 0 0 0 20 0h-3" />
      </svg>
    );
  }
  if (portType === 'DP') {
    return (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M12 22V9" />
        <path d="M18 15l-6-6-6 6" />
        <path d="M4 4h16" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12 2v13" />
      <path d="M6 9l6 6 6-6" />
      <path d="M4 20h16" />
    </svg>
  );
}

function InfoIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5.5" />
      <circle cx="12" cy="8" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  );
}

function DocIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6" />
    </svg>
  );
}

function FolderIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M6 2.5h8l5 5v12.5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-15.5a2 2 0 0 1 2-2z" />
      <path d="M14 2.5v4a1 1 0 0 0 1 1h4" />
      <path d="M8 12h8" />
      <path d="M8 15.5h8" />
      <path d="M8 19h3" />
    </svg>
  );
}

function MailIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3 7 9 6 9-6" />
    </svg>
  );
}

function MasterIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M3 18h18" />
      <path d="M5 18V9l7-4 7 4v9" />
      <path d="M9 18v-5h6v5" />
    </svg>
  );
}

function DetailsInfoPopup() {
  return (
    <div className={styles.infoPop}>
      <div className={styles.infoPopTitle}>How this page works</div>
      <ol className={styles.infoPopSteps}>
        <li>
          Vessel, voyage and cargo <b>Details</b> are filled in for you — grey fields are pulled from earlier system entries, white fields stay editable.
        </li>
        <li>
          Click a coloured letter button under Letters to Agent / Letters to Master to select that type and open a live <b>preview</b>. Only one letter type can be active at a time; types without a preview stay disabled.
        </li>
        <li>
          Adjust the <b>Letter Text</b> to suit the selected letter.
        </li>
        <li>
          From the preview, <b>Save</b> (enables agent portal login for this port and stores the letter once per LP/DP),
          {' '}
          <b>Email</b>, or <b>Download</b> the PDF.
        </li>
        <li>
          Saved letters appear under <b>Saved Letters</b> for the selected LP/DP port.
          Open a saved entry to view the letter PDF in a new tab.
        </li>
      </ol>
    </div>
  );
}

function portTypeChipClass(portType) {
  const type = String(portType || '').toUpperCase();
  if (type.startsWith('DP')) return styles.chipPortDP;
  if (type.startsWith('LP')) return styles.chipPortLP;
  if (type === 'TP') return styles.chipPortTP || '';
  if (type === 'TC') return styles.chipPortTC;
  return '';
}

/** Port types that get a letter tab; the others (TP, OPA) are cost-sheet legs without letters. */
function isLetterPort(port) {
  const type = String(port?.portType || '').toUpperCase();
  return type === 'LP' || type === 'DP' || type === 'TC';
}

function defaultLetterPortKey(ports, preferredKey = '') {
  const visible = (ports || []).filter(isLetterPort);
  if (preferredKey && visible.some((port) => port.key === preferredKey)) return preferredKey;
  return visible.find((port) => String(port.portType).toUpperCase() === 'LP')?.key
    || visible[0]?.key
    || '';
}

function letterTypeLabel(letterType) {
  return LETTER_TYPE_META[letterType]?.label || (letterType ? String(letterType) : 'Letter');
}

function letterTypeChipClass(letterType) {
  const color = LETTER_TYPE_META[letterType]?.color || 'orange';
  return styles[`chipLetter${color[0].toUpperCase()}${color.slice(1)}`] || styles.chipLetterOrange;
}

function pdfHrefForRecord(record, comId, activePort, pdfPath) {
  const type = record.letterType && LETTER_TYPE_META[record.letterType]
    ? record.letterType
    : 'voyage';
  const params = new URLSearchParams({
    type,
    genAgencyId: record.genAgencyId,
    portType: record.portType || activePort?.portType || '',
    comId,
    portId: record.portId || activePort?.portId || '',
    agentCode: record.vendorId || activePort?.agentCode || '',
    randomId: record.randomId || activePort?.randomId || '',
  });
  return `${pdfPath(record.genAgencyId)}?${params}`;
}

function SavedLettersDropdown({
  records,
  comId,
  activePort,
  pdfPath,
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    const handleEscape = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [open]);

  const popup = open && typeof document !== 'undefined'
    ? createPortal(
      <div
        className={styles.savedPopupOverlay}
        role="presentation"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) setOpen(false);
        }}
      >
        <div
          className={styles.savedPopup}
          role="dialog"
          aria-modal="true"
          aria-labelledby="vc-saved-letters-title"
        >
          <div className={styles.savedPopupHead}>
            <div>
              <div className={styles.savedPopupTitle} id="vc-saved-letters-title">Saved Letters</div>
              <div className={styles.savedPopupSub}>
                {records.length}
                {' '}
                {records.length === 1 ? 'letter' : 'letters'}
                {' '}
                for this port
              </div>
            </div>
            <button
              type="button"
              className={styles.savedPopupClose}
              aria-label="Close saved letters"
              onClick={() => setOpen(false)}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
          <div className={styles.savedPopupBody}>
            {!records.length ? (
              <div className={styles.savedEmpty}>No saved letters yet for this port.</div>
            ) : (
              records.map((record) => {
                const portType = String(record.portType || activePort?.portType || '').toUpperCase();
                const portLabel = [record.portName, record.countryName].filter(Boolean).join(', ') || '—';
                const pdfHref = pdfHrefForRecord(record, comId, activePort, pdfPath);
                const agentLabel = record.agentName || 'No agent assigned on worksheet';
                const savedBy = record.savedByName || '';
                return (
                  <a
                    key={record.genAgencyId}
                    className={styles.savedRow}
                    href={pdfHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Open letter PDF"
                  >
                    <div className={styles.slTop}>
                      <div className={styles.slPortWrap}>
                        <span className={`${styles.chipPort} ${portTypeChipClass(portType)}`}>
                          {portType.startsWith('DP') ? 'DP' : portType.startsWith('LP') ? 'LP' : portType || '—'}
                        </span>
                        <span className={styles.slPort}>{portLabel}</span>
                      </div>
                      <span className={`${styles.chipLetter} ${letterTypeChipClass(record.letterType)}`}>
                        {letterTypeLabel(record.letterType)}
                      </span>
                    </div>
                    <div className={styles.slMeta}>{agentLabel}</div>
                    <div className={styles.slMeta}>
                      {record.date ? `Saved on ${record.date}` : 'Saved'}
                      {savedBy ? `, by ${savedBy}` : ''}
                    </div>
                  </a>
                );
              })
            )}
          </div>
        </div>
      </div>,
      document.body,
    )
    : null;

  return (
    <div className={styles.savedLtrWrap}>
      <button
        type="button"
        className={`${styles.gprlQuickbtn} ${styles.savedTrigger}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <FolderIcon />
        Saved Letters
        <span className={styles.slFilesCount}>{records.length}</span>
      </button>
      {popup}
    </div>
  );
}

function focusMandatoryField(fieldId) {
  if (!fieldId || typeof document === 'undefined') return false;

  const byId = document.getElementById(fieldId);
  const byData = document.querySelector(`[data-field="${CSS.escape(fieldId)}"]`);
  const byLabel = document.querySelector(`label[for="${CSS.escape(fieldId)}"]`);
  const container = byData
    || byId?.closest('[class*="fItem"]')
    || byId?.closest('td')
    || byLabel?.parentElement
    || byId;

  let focusable = null;
  if (byId && typeof byId.focus === 'function' && !byId.disabled) {
    focusable = byId;
  } else if (byData) {
    focusable = byData.querySelector(
      'button:not([disabled]), input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), select:not([disabled])',
    );
  }
  if (!focusable && container) {
    focusable = container.querySelector(
      'button:not([disabled]), input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), select:not([disabled])',
    );
  }

  const scrollTarget = focusable || container || byData || byId;
  if (!scrollTarget) return false;

  scrollTarget.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });

  if (container?.classList && pageStyles.fieldHighlight) {
    container.classList.add(pageStyles.fieldHighlight);
    window.setTimeout(() => container.classList.remove(pageStyles.fieldHighlight), 2500);
  }

  const applyFocus = () => {
    const el = focusable || document.getElementById(fieldId);
    if (!el || typeof el.focus !== 'function') return;
    try {
      el.focus({ preventScroll: true });
    } catch {
      el.focus();
    }
    if (typeof el.select === 'function' && el.tagName === 'INPUT') {
      try { el.select(); } catch { /* ignore */ }
    }
  };

  applyFocus();
  window.requestAnimationFrame(() => {
    applyFocus();
    window.setTimeout(applyFocus, 50);
    window.setTimeout(applyFocus, 150);
    window.setTimeout(applyFocus, 300);
  });
  return true;
}

async function alertThenFocus(alertFn, alertOpts, fieldId) {
  focusMandatoryField(fieldId);
  await alertFn(alertOpts);
  await new Promise((resolve) => {
    window.requestAnimationFrame(() => {
      window.setTimeout(() => {
        focusMandatoryField(fieldId);
        resolve();
      }, 80);
    });
  });
}

function LetterQuickButtons({
  types,
  activeId,
  portType,
  locked = false,
  onSelect,
  onPreview,
}) {
  return (
    <div className={styles.gprlQuickbtnRow} role="radiogroup" aria-label="Letter type">
      {types.map((item) => {
        const blockedForTp = item.nonTpOnly && portType === 'TP';
        const noPreview = !item.hasPreview;
        const unavailable = blockedForTp || noPreview || locked;
        const isActive = activeId === item.id && !unavailable;
        const className = [
          styles.gprlQuickbtn,
          styles[`c${item.color[0].toUpperCase()}${item.color.slice(1)}`] || '',
          isActive ? styles.isActive : '',
          !isActive ? styles.muted : '',
        ].filter(Boolean).join(' ');

        let title = `Select and preview ${item.label}`;
        if (locked) title = 'Letter is locked';
        else if (blockedForTp) title = 'Not available for this port type';
        else if (noPreview) title = 'Preview not available yet';

        return (
          <button
            key={item.id}
            type="button"
            role="radio"
            aria-checked={isActive}
            className={className}
            disabled={unavailable}
            title={title}
            onClick={() => {
              if (unavailable) return;
              onSelect(item.id);
              onPreview(item.id);
            }}
          >
            <DocIcon />
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

/** Letters for Spot and TC Ops; `profile` names an AGENCY_LETTER_PROFILES entry. */
export default function OpsVcAgencyLetterPage({ profile: profileKey }) {
  const profile = AGENCY_LETTER_PROFILES[profileKey];
  const alert = useAlert();
  const [searchParams, setSearchParams] = useSearchParams();
  const comId = searchParams.get('comid') || searchParams.get('comId') || '';
  const page = searchParams.get('page') || '1';
  const flashMsg = searchParams.get('msg');
  const flash = useTimedFlash(flashMsg != null && flashMsg !== '' ? FLASH[Number(flashMsg)] : null);
  const [form, setForm] = useState(null);
  const [activeKey, setActiveKey] = useState('');
  const [drafts, setDrafts] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [previewLetterId, setPreviewLetterId] = useState(null);
  const [newPort, setNewPort] = useState({ portId: '', portName: '', agentCode: '' });
  const [addingPort, setAddingPort] = useState(false);

  const backHref = useMemo(() => {
    const path = profile.backPaths[Number(page)] || profile.backPaths[1];
    return appPath(path);
  }, [profile, page]);

  const load = async (preferredKey = '') => {
    setLoading(true);
    setError('');
    try {
      const data = await profile.fetchForm(comId);
      setForm(data);
      const nextDrafts = {};
      (data.ports || []).forEach((port) => {
        nextDrafts[port.key] = draftFromPort(port, data);
      });
      setDrafts(nextDrafts);
      setActiveKey(defaultLetterPortKey(data.ports, preferredKey));
    } catch (err) {
      setForm(null);
      setError(err.message || 'Failed to load port related letters.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!comId) {
      setError('COMID is required.');
      setLoading(false);
      return;
    }
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile, comId]);

  const activePort = form?.ports?.find((port) => port.key === activeKey) || null;
  const draft = activeKey ? drafts[activeKey] : null;
  const lookups = form?.lookups || { entityTypes: [], countries: [], shipOwners: [], ports: [] };
  // LP/DP tabs on top drive which saved letters appear (this port only).
  const savedRecords = useMemo(
    () => (activePort?.records || []).filter((row) => row.letterType),
    [activePort],
  );
  const pdfRecord = useMemo(() => {
    const records = activePort?.records || [];
    if (previewLetterId) {
      const typed = records.find((row) => row.letterType === previewLetterId);
      if (typed) return typed;
    }
    if (draft?.genAgencyId) {
      const byId = records.find((row) => String(row.genAgencyId) === String(draft.genAgencyId));
      if (byId) return byId;
      return {
        genAgencyId: draft.genAgencyId,
        portType: activePort?.portType,
        portId: activePort?.portId,
        vendorId: activePort?.agentCode,
        randomId: activePort?.randomId,
        letterType: previewLetterId || '',
      };
    }
    return records[0] || null;
  }, [draft, activePort, previewLetterId]);

  const alreadySavedPreview = useMemo(
    () => Boolean(previewLetterId && savedRecords.some((row) => row.letterType === previewLetterId)),
    [previewLetterId, savedRecords],
  );

  const patchDraft = (patch) => {
    setDrafts((prev) => ({
      ...prev,
      [activeKey]: { ...prev[activeKey], ...patch },
    }));
  };

  const patchBunker = (index, patch) => {
    const bunkers = draft.bunkers.map((row, i) => (i === index ? { ...row, ...patch } : row));
    patchDraft({ bunkers });
  };

  const addBunker = async () => {
    const lastIndex = draft.bunkers.length - 1;
    const last = draft.bunkers[lastIndex];
    if (!last?.grade || !last?.supplier || !last?.physical) {
      const fieldId = !last?.grade
        ? `vc-agency-bunker-grade-${lastIndex}`
        : !last?.supplier
          ? `vc-agency-bunker-supplier-${lastIndex}`
          : `vc-agency-bunker-physical-${lastIndex}`;
      await alertThenFocus(alert, {
        title: 'Missing Information',
        message: 'Please fill Grade, Supplier and Physical before adding another bunker row.',
        confirmLabel: 'OK',
      }, fieldId);
      return;
    }
    setError('');
    patchDraft({ bunkers: [...draft.bunkers, emptyBunker()] });
  };

  const openPreview = (id) => {
    setPreviewLetterId(id);
  };

  const handlePreviewSave = async (letterId) => {
    if (!activePort || !draft || !letterId) return;
    if (activePort.locked) {
      await alert({
        title: 'Locked',
        message: 'This port letter is locked and cannot be saved again.',
        confirmLabel: 'OK',
      });
      return;
    }
    if (savedRecords.some((row) => row.letterType === letterId)) {
      await alert({
        title: 'Already saved',
        message: 'This letter has already been saved for this LP/DP.',
        confirmLabel: 'OK',
      });
      return;
    }
    if (!activePort.agentCode) {
      await alertThenFocus(alert, {
        title: 'Missing Information',
        message: 'Please add Vendor in cost sheet for this port.',
        confirmLabel: 'OK',
      }, 'vc-agency-agent');
      return;
    }
    if (!draft.etaDate1) {
      await alertThenFocus(alert, {
        title: 'Missing Information',
        message: 'Please add ETA Date.',
        confirmLabel: 'OK',
      }, 'vc-agency-eta-date');
      return;
    }

    const isMasterLetter = letterId === 'voyage' || letterId === 'master-bunker';
    setSaving(true);
    setError('');
    try {
      const result = await profile.saveLetter({
        comId,
        portType: activePort.portType,
        portId: activePort.portId,
        randomId: activePort.randomId,
        vendorId: activePort.agentCode,
        genAgencyId: null,
        letterType: letterId,
        submitId: 1,
        date: draft.date,
        qty: draft.qty,
        countryId: draft.countryId,
        username: draft.username,
        password: draft.password,
        etaDate1: draft.etaDate1,
        masterName: draft.masterName,
        cargoDetails: isMasterLetter
          ? (draft.masterLetterText || draft.cargoDetails)
          : (draft.agentLetterText || draft.cargoDetails),
        tolerance: draft.tolerance,
        shipOwner: draft.shipOwner,
        etaDate: draft.etaDate,
        bunkerSurveyor: draft.bunkerSurveyor,
        bunkerSurveyorCom: draft.bunkerSurveyorCom,
        entities: draft.entities,
        bunkers: draft.bunkers,
      });

      setPreviewLetterId(null);
      const next = new URLSearchParams(searchParams);
      next.set('msg', String(result.msg ?? 0));
      setSearchParams(next, { replace: true });
      await load(activeKey);

      // After save: focus agent portal credentials on this page.
      window.requestAnimationFrame(() => {
        focusMandatoryField('vc-agency-username');
      });
    } catch (err) {
      await alert({
        title: 'Error',
        message: err.message || 'Failed to save letter.',
        confirmLabel: 'OK',
      });
    } finally {
      setSaving(false);
    }
  };

  const showBunkerEditors = draft?.agentLetterType === 'agent-bunker'
    || draft?.masterLetterType === 'master-bunker';

  const letterPorts = useMemo(
    () => (form?.ports || []).filter(isLetterPort),
    [form?.ports],
  );

  // TC port calls are picked by hand: the server builds the Port, the page adds it as a tab.
  const addPortCall = async () => {
    if (!newPort.portId || !newPort.agentCode) {
      await alert({
        title: 'Missing Information',
        message: 'Please pick a port and an agent for the port call.',
        confirmLabel: 'OK',
      });
      return;
    }
    setAddingPort(true);
    setError('');
    try {
      const port = await profile.fetchPort({ comId, portId: newPort.portId, agentCode: newPort.agentCode });
      setForm((prev) => (prev.ports.some((item) => item.key === port.key)
        ? prev
        : { ...prev, ports: [...prev.ports, port] }));
      setDrafts((prev) => (prev[port.key] ? prev : { ...prev, [port.key]: draftFromPort(port, form) }));
      setActiveKey(port.key);
      setNewPort({ portId: '', portName: '', agentCode: '' });
    } catch (err) {
      setError(err.message || 'Failed to add port call.');
    } finally {
      setAddingPort(false);
    }
  };
  const voyageNo = form?.voyageNo || form?.nomId || '';
  const worksheetHref = comId && form?.worksheetId
    ? appPath(`${profile.worksheetRoute}?comid=${encodeURIComponent(comId)}&cost_sheet_id=${encodeURIComponent(form.worksheetId)}&page=${encodeURIComponent(page || '1')}`)
    : '';

  return (
    <>
      <VoyageOpsHeading
        title="Letters"
        contractType={profile.contractTypeLabel(form)}
        voyageNo={voyageNo}
        vesselName={form?.vesselName || ''}
        worksheetHref={worksheetHref}
      />
      <OpsVcBackHeaderActions backHref={backHref} disabled={loading || saving} />

      <div className={`zafira-page ${pageStyles.page}`}>
        {(loading || saving) ? <LoadingOverlay show={loading || saving} fullScreen={false} /> : null}
        {flash ? (
          <div className={flash.type === 'error' ? pageStyles.error : pageStyles.flashSuccess}>{flash.text}</div>
        ) : null}
        {error ? <div className={pageStyles.error}>{error}</div> : null}

        {!loading && form && profile.addPortCall ? (
          <div className={styles.addPortRow}>
            <div className={styles.fItem}>
              <label htmlFor="vc-agency-new-port">Port of call</label>
              <PortSearchSelect
                id="vc-agency-new-port"
                value={newPort.portId}
                label={newPort.portName}
                clearable={false}
                onChange={(portId, portName) => setNewPort((prev) => ({ ...prev, portId, portName }))}
              />
            </div>
            <div className={styles.fItem}>
              <label htmlFor="vc-agency-new-agent">Agent</label>
              <CardSelect
                id="vc-agency-new-agent"
                value={newPort.agentCode}
                options={lookupOptions(lookups.agents || [], '---Select agent---')}
                placeholder="---Select agent---"
                ariaLabel="Agent"
                align="start"
                onChange={(agentCode) => setNewPort((prev) => ({ ...prev, agentCode }))}
              />
            </div>
            <button
              type="button"
              className={styles.gprlQuickbtn}
              disabled={addingPort}
              onClick={addPortCall}
            >
              Add port call
            </button>
          </div>
        ) : null}

        {!loading && form && !letterPorts.length ? (
          <div className={pageStyles.empty}>{profile.emptyMessage(form)}</div>
        ) : null}

        {letterPorts.length ? (
          <>
            <div className={styles.portTabs}>
              {letterPorts.map((port) => (
                <button
                  key={port.key}
                  type="button"
                  className={port.key === activeKey ? `${styles.portTab} ${styles.portTabActive}` : styles.portTab}
                  onClick={() => setActiveKey(port.key)}
                >
                  <span className={styles.ptIco}>
                    <PortTypeIcon portType={port.portType} />
                  </span>
                  <PortTabLabel label={port.tabLabel} />
                </button>
              ))}
            </div>

            {activePort && draft ? (
              <div className={styles.gprlMain}>
                <div className={styles.formCard}>
                  <div className={styles.sectionBlock}>
                    <div className={styles.sectionHead}>
                      <div
                        className={`${styles.sectionIco} ${styles.sectionIcoNavy} ${styles.infoTrigger}`}
                        tabIndex={0}
                      >
                        <InfoIcon />
                        <DetailsInfoPopup />
                      </div>
                      <div className={styles.sectionTitles}>
                        <div className={styles.sectionTitle}>Details</div>
                        <div className={styles.sectionSub}>Core information used to draft the letter</div>
                      </div>
                    </div>
                    <div className={`${styles.fGrid} ${styles.detailsGrid}`}>
                      <div className={styles.fItem}>
                        <label htmlFor="vc-agency-date">Date</label>
                        <DmyDateInput
                          id="vc-agency-date"
                          value={draft.date}
                          onChange={(v) => {
                            const next = { date: v };
                            // Keep saved login username stable; refresh for new drafts only.
                            if (!draft.genAgencyId && activePort?.agentCode) {
                              next.username = generateAgentUsername(
                                agentNameForUsername(activePort.agentName),
                                v,
                              ) || draft.username;
                            }
                            patchDraft(next);
                          }}
                          disabled={activePort.locked}
                        />
                      </div>
                      <div className={styles.fItem}>
                        <label htmlFor="vc-agency-vessel">Vessel</label>
                        <TextInput id="vc-agency-vessel" value={form.vesselName || ''} readOnly />
                      </div>
                      <div className={styles.fItem}>
                        <label htmlFor="vc-agency-voyage">Voyage No</label>
                        <TextInput id="vc-agency-voyage" value={form.nomId || ''} readOnly />
                      </div>
                        <div className={styles.fItem} data-field="vc-agency-agent">
                        <label htmlFor="vc-agency-agent">Agent Name</label>
                        <TextInput
                          id="vc-agency-agent"
                          value={activePort.agentName || ''}
                          readOnly
                          placeholder="No agent assigned on worksheet"
                        />
                      </div>
                      <div className={styles.fItem}>
                        <label htmlFor="vc-agency-master-name">Master&apos;s Name</label>
                        <TextInput
                          id="vc-agency-master-name"
                          value={draft.masterName}
                          onChange={(e) => patchDraft({ masterName: e.target.value })}
                          disabled={activePort.locked}
                        />
                      </div>
                      <div className={styles.fItem}>
                        <label htmlFor="vc-agency-qty">Cargo Qty (MT)</label>
                        <TextInput
                          id="vc-agency-qty"
                          value={draft.qty}
                          onChange={(e) => patchDraft({ qty: e.target.value })}
                          disabled={activePort.locked}
                        />
                      </div>
                      <div className={styles.fItem} data-field="vc-agency-eta-date">
                        <label htmlFor="vc-agency-eta-date">ETA Date</label>
                        <DmyDateInput
                          id="vc-agency-eta-date"
                          enableTime
                          value={draft.etaDate1}
                          onChange={(v) => patchDraft({ etaDate1: v })}
                          disabled={activePort.locked}
                        />
                      </div>
                      <div className={`${styles.fItem} ${styles.fItemCred}`}>
                        <label htmlFor="vc-agency-username">Username</label>
                        <TextInput id="vc-agency-username" value={draft.username} readOnly placeholder="Auto-generated once agent is selected" />
                      </div>
                      <div className={`${styles.fItem} ${styles.fItemCred}`}>
                        <label htmlFor="vc-agency-password">Password</label>
                        <TextInput
                          id="vc-agency-password"
                          type="text"
                          value={draft.password}
                          readOnly
                          autoComplete="off"
                          placeholder="Auto-generated once agent is selected"
                        />
                      </div>
                    </div>
                  </div>

                  <div className={styles.sectionBlock}>
                    <div className={styles.sectionHead}>
                      <div className={`${styles.sectionIco} ${styles.sectionIcoBlue}`}>
                        <MailIcon />
                      </div>
                      <div className={styles.sectionTitles}>
                        <div className={styles.sectionTitle}>Letters to Agent</div>
                        <div className={styles.sectionSub}>Generate the letter sent to the appointed port agent</div>
                      </div>
                    </div>

                    <LetterQuickButtons
                      types={AGENT_LETTER_TYPES}
                      activeId={draft.agentLetterType}
                      portType={activePort.portType}
                      locked={activePort.locked}
                      onSelect={(id) => patchDraft({ agentLetterType: id })}
                      onPreview={openPreview}
                    />

                    <div className={`${styles.fItem} ${styles.ltrTextbox}`}>
                      <label htmlFor="vc-agency-agent-letter-text">Letter Text</label>
                      <textarea
                        id="vc-agency-agent-letter-text"
                        rows={2}
                        value={draft.agentLetterText}
                        disabled={activePort.locked}
                        onChange={(e) => patchDraft({ agentLetterText: e.target.value })}
                      />
                    </div>

                    <SavedLettersDropdown
                      records={savedRecords}
                      comId={comId}
                      activePort={activePort}
                      pdfPath={profile.pdfPath}
                    />
                  </div>

                  <div className={styles.sectionBlock}>
                    <div className={styles.sectionHead}>
                      <div className={`${styles.sectionIco} ${styles.sectionIcoAmber}`}>
                        <MasterIcon />
                      </div>
                      <div className={styles.sectionTitles}>
                        <div className={styles.sectionTitle}>Letters to Master</div>
                        <div className={styles.sectionSub}>
                          Generate the voyage instructions or bunkers-stemmed letter sent to the Master
                        </div>
                      </div>
                    </div>

                    <LetterQuickButtons
                      types={MASTER_LETTER_TYPES}
                      activeId={draft.masterLetterType}
                      portType={activePort.portType}
                      locked={activePort.locked}
                      onSelect={(id) => patchDraft({ masterLetterType: id })}
                      onPreview={openPreview}
                    />

                    <div className={`${styles.fItem} ${styles.ltrTextbox}`}>
                      <label htmlFor="vc-agency-master-letter-text">Letter Text</label>
                      <textarea
                        id="vc-agency-master-letter-text"
                        rows={3}
                        value={draft.masterLetterText}
                        disabled={activePort.locked}
                        onChange={(e) => patchDraft({
                          masterLetterText: e.target.value,
                          cargoDetails: e.target.value,
                        })}
                      />
                    </div>

                    {showBunkerEditors ? (
                      <>
                        <div className={`${styles.fGrid} ${styles.bunkerFields}`}>
                          <div className={styles.fItem}>
                            <label htmlFor="vc-agency-bunker-eta">ETA (LT)</label>
                            <DmyDateInput
                              id="vc-agency-bunker-eta"
                              enableTime
                              value={draft.etaDate}
                              onChange={(v) => patchDraft({ etaDate: v })}
                              disabled={activePort.locked}
                            />
                          </div>
                          <div className={styles.fItem}>
                            <label htmlFor="vc-agency-bunker-surveyor">Bunker Surveyor (Name)</label>
                            <TextInput
                              id="vc-agency-bunker-surveyor"
                              value={draft.bunkerSurveyor}
                              onChange={(e) => patchDraft({ bunkerSurveyor: e.target.value })}
                              disabled={activePort.locked}
                            />
                          </div>
                          <div className={`${styles.fItem} ${styles.fItemGrow}`}>
                            <label htmlFor="vc-agency-bunker-surveyor-com">Bunker Surveyor (Company and Contact)</label>
                            <TextInput
                              id="vc-agency-bunker-surveyor-com"
                              value={draft.bunkerSurveyorCom}
                              onChange={(e) => patchDraft({ bunkerSurveyorCom: e.target.value })}
                              disabled={activePort.locked}
                              placeholder="Company name and contact details"
                            />
                          </div>
                        </div>

                        <table className={styles.miniAddTable}>
                          <thead>
                            <tr>
                              <th style={{ width: 36 }}>#</th>
                              <th>Bunkering Port</th>
                              <th>Grade</th>
                              <th>Supplier</th>
                              <th>Physical</th>
                              <th>Quantity (MT)</th>
                            </tr>
                          </thead>
                          <tbody>
                            {draft.bunkers.map((row, index) => (
                              <tr key={`bunker-${index}`}>
                                <td>
                                  {!activePort.locked ? (
                                    <RowDelButton
                                      title="Remove"
                                      onClick={() => patchDraft({
                                        bunkers: draft.bunkers.filter((_, i) => i !== index).length
                                          ? draft.bunkers.filter((_, i) => i !== index)
                                          : [emptyBunker()],
                                      })}
                                    />
                                  ) : '—'}
                                </td>
                                <td>
                                  <div className={styles.cardSelect}>
                                    <CardSelect
                                      value={row.bunkerPort}
                                      options={lookupOptions(lookups.ports)}
                                      placeholder="---Select from list---"
                                      ariaLabel="Bunkering Port"
                                      align="start"
                                      disabled={activePort.locked}
                                      onChange={(next) => patchBunker(index, { bunkerPort: next })}
                                    />
                                  </div>
                                </td>
                                <td>
                                  <TextInput
                                    id={`vc-agency-bunker-grade-${index}`}
                                    data-field={`vc-agency-bunker-grade-${index}`}
                                    value={row.grade}
                                    onChange={(e) => patchBunker(index, { grade: e.target.value })}
                                    disabled={activePort.locked}
                                  />
                                </td>
                                <td>
                                  <TextInput
                                    id={`vc-agency-bunker-supplier-${index}`}
                                    data-field={`vc-agency-bunker-supplier-${index}`}
                                    value={row.supplier}
                                    onChange={(e) => patchBunker(index, { supplier: e.target.value })}
                                    disabled={activePort.locked}
                                  />
                                </td>
                                <td>
                                  <TextInput
                                    id={`vc-agency-bunker-physical-${index}`}
                                    data-field={`vc-agency-bunker-physical-${index}`}
                                    value={row.physical}
                                    onChange={(e) => patchBunker(index, { physical: e.target.value })}
                                    disabled={activePort.locked}
                                  />
                                </td>
                                <td>
                                  <TextInput
                                    value={row.quantity}
                                    onChange={(e) => patchBunker(index, { quantity: e.target.value })}
                                    disabled={activePort.locked}
                                  />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        {!activePort.locked ? (
                          <RowAddButton
                            className={styles.addRowGap}
                            label="Add"
                            title="Add bunker nomination row"
                            onClick={addBunker}
                          />
                        ) : null}
                      </>
                    ) : null}

                    <SavedLettersDropdown
                      records={savedRecords}
                      comId={comId}
                      activePort={activePort}
                      pdfPath={profile.pdfPath}
                    />
                  </div>
                </div>
              </div>
            ) : null}
          </>
        ) : null}
      </div>

      <OpsVcAgencyLetterPreviewModal
        pdfPath={profile.pdfPath}
        open={Boolean(previewLetterId)}
        letterId={previewLetterId || 'pda'}
        onClose={() => setPreviewLetterId(null)}
        form={form}
        activePort={activePort}
        draft={draft}
        comId={comId}
        pdfRecord={pdfRecord}
        alreadySaved={alreadySavedPreview}
        saving={saving}
        onSave={() => handlePreviewSave(previewLetterId)}
      />
    </>
  );
}
