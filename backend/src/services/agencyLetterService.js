import { isDbConfigured } from '../config.js';
import {
  dbDeleteAgencyLetter,
  dbGetAgencyLetterForm,
  dbGetAgencyLetterPort,
  dbSaveAgencyLetter,
} from './agencyLetterDb.js';

/** The in-memory demo data covers Spot only; other profiles need the database. */
function requireMockProfile(profile) {
  if (profile === 'spot') return;
  throw mockUnavailable();
}

function mockUnavailable() {
  const error = new Error('Letters for this voyage type need the database.');
  error.status = 503;
  return error;
}

const MOCK_FORM = {
  comId: '1001',
  costSheetId: '2001',
  nomId: '26-001',
  vesselName: 'ATLANTIC STAR',
  vessel: {
    loa: '225',
    breadth: '32.2',
    draft: '14.5',
    dwt: '82000',
    grt: '7041',
    nrt: '4928.70',
  },
  cargoDefault: 'Coal',
  toleranceDefault: '10%',
  agencyNumber: '001',
  lookups: {
    entityTypes: [
      { id: '2', name: 'Agent' },
      { id: '1', name: 'Charterer' },
    ],
    countries: [
      { id: '1', name: 'Singapore' },
      { id: '2', name: 'India' },
    ],
    shipOwners: [
      { id: 'OWN1', name: 'Ocean Owners (OWN1)' },
    ],
    ports: [
      { id: '10', name: 'Singapore' },
      { id: '20', name: 'Mundra' },
    ],
  },
  ports: [
    {
      key: 'LP-10-101',
      tabLabel: 'LP-Singapore',
      portType: 'LP',
      portId: '10',
      portName: 'Singapore',
      randomId: '101',
      agentCode: 'AG001',
      agentName: 'Port Agent (AG001)',
      qty: '50000',
      defaultEntityName: 'Ops Desk',
      defaultEntityEmail: 'agent@example.com',
      etaFixture: '',
      etaNoon: '18-01-2026 08:00',
      defaultUsername: 'POR-18012026',
      letter: null,
      entities: [{ entity: '2', name: 'Ops Desk', email: 'agent@example.com' }],
      bunkers: [{ bunkerPort: '', grade: '', supplier: '', physical: '', quantity: '' }],
      records: [],
      locked: false,
    },
  ],
};

let mockForm = structuredClone(MOCK_FORM);
let mockNextId = 5001;

export async function getAgencyLetterForm(comId, profile = 'spot') {
  if (isDbConfigured()) return dbGetAgencyLetterForm(comId, profile);
  requireMockProfile(profile);
  if (String(comId) !== String(mockForm.comId)) {
    const error = new Error('Ops voyage not found.');
    error.status = 404;
    throw error;
  }
  return structuredClone(mockForm);
}

export async function saveAgencyLetter(payload = {}, profile = 'spot') {
  if (isDbConfigured()) return dbSaveAgencyLetter(payload, profile);
  requireMockProfile(profile);
  const port = mockForm.ports.find((item) => item.key === `${payload.portType}-${payload.portId}-${payload.randomId}`);
  if (!port) {
    const error = new Error('Port tab not found.');
    error.status = 404;
    throw error;
  }
  if (!payload.etaDate1) {
    const error = new Error('Please add ETA Date.');
    error.status = 400;
    throw error;
  }

  const letterType = String(payload.letterType || '').trim();
  if (letterType && port.records.some((row) => row.letterType === letterType)) {
    const error = new Error('This letter has already been saved for this port.');
    error.status = 409;
    error.msg = 3;
    throw error;
  }

  const prior = port.records[0] || port.letter;
  const genAgencyId = letterType ? mockNextId++ : (payload.genAgencyId || mockNextId++);
  const letter = {
    genAgencyId,
    date: payload.date || '',
    qty: payload.qty || '',
    countryId: String(payload.countryId || ''),
    countryName: mockForm.lookups.countries.find((c) => c.id === String(payload.countryId))?.name || '',
    username: payload.username || prior?.username || port.defaultUsername,
    password: String(payload.password || prior?.password || '').trim() || `Ag${Math.random().toString(36).slice(2, 8)}`,
    etaDate1: payload.etaDate1 || '',
    masterName: payload.masterName || '',
    cargoDetails: payload.cargoDetails || '',
    tolerance: payload.tolerance || '',
    shipOwner: payload.shipOwner || '',
    etaDate: payload.etaDate || '',
    bunkerSurveyor: payload.bunkerSurveyor || '',
    bunkerSurveyorCom: payload.bunkerSurveyorCom || '',
    status: Number(payload.submitId) === 2 ? 2 : 1,
    vendorId: payload.vendorId || port.agentCode,
    letterType,
  };

  port.letter = letter;
  port.entities = Array.isArray(payload.entities) && payload.entities.length
    ? payload.entities
    : port.entities;
  port.bunkers = Array.isArray(payload.bunkers) && payload.bunkers.length
    ? payload.bunkers
    : port.bunkers;
  port.locked = letter.status === 2;

  const record = {
    index: (port.records?.length || 0) + 1,
    genAgencyId,
    countryName: letter.countryName,
    portName: port.portName,
    cargoDetails: letter.cargoDetails,
    agentName: port.agentName,
    date: letter.date,
    username: letter.username,
    password: letter.password,
    portType: port.portType,
    vendorId: letter.vendorId,
    randomId: port.randomId,
    portId: port.portId,
    letterType,
    savedByName: 'Mike Ross',
  };
  if (letterType) {
    port.records = [record, ...(port.records || [])];
  } else {
    port.records = [record];
  }

  return { msg: 0, genAgencyId, submitId: letter.status };
}

export async function deleteAgencyLetter(genAgencyId, profile = 'spot') {
  if (isDbConfigured()) return dbDeleteAgencyLetter(genAgencyId, profile);
  requireMockProfile(profile);
  for (const port of mockForm.ports) {
    const before = port.records.length;
    port.records = port.records.filter((row) => String(row.genAgencyId) !== String(genAgencyId));
    if (port.records.length !== before) {
      if (String(port.letter?.genAgencyId) === String(genAgencyId)) {
        port.letter = null;
        port.locked = false;
      }
      return { msg: 0 };
    }
  }
  const error = new Error('Agency letter not found.');
  error.status = 404;
  throw error;
}

export async function getAgencyLetterPort(profile, query = {}) {
  if (isDbConfigured()) return dbGetAgencyLetterPort(profile, query);
  throw mockUnavailable();
}

export function __resetAgencyLetterMockForTests() {
  mockForm = structuredClone(MOCK_FORM);
  mockNextId = 5001;
}
