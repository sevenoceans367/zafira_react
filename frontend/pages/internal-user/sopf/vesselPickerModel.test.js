import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  filterVesselList,
  normalizeVesselSearchTerm,
  showsPickedVessel,
  vesselListFilterTerm,
} from './vesselPickerModel.js';
import { searchEstimatePorts, searchVessels } from '../../../services/estimateDetail.js';

// The estimate Vessel field lists every vessel of the business type on click, like the Legacy
// <select id="selVName"> (getVesselTypeListMemberWise, functions_internal_user_dryout.inc.php:7686),
// and typing filters that list.

const LIST = [
  { id: '7', vesselName: 'ALECOS M', name: 'ALECOS M(GRC-Oil/Chemical Tanker-6506850)', imoNo: '6506850' },
  { id: '9', vesselName: 'ALHENA', name: 'ALHENA(LBR-Oil/Chemical Tanker-9538141)', imoNo: '9538141' },
  { id: '12', vesselName: 'ANTARES', name: 'ANTARES(BHS-Oil/Chemical Tanker-9723019)', imoNo: '9723019' },
];

describe('vessel picker list filter', () => {
  it('an empty box shows the whole list in the order loaded', () => {
    assert.deepEqual(filterVesselList(LIST, '').map((v) => v.id), ['7', '9', '12']);
    assert.deepEqual(filterVesselList(LIST, vesselListFilterTerm('', '', '')).map((v) => v.id), ['7', '9', '12']);
  });

  it('typing filters by name or IMO, case-insensitive', () => {
    assert.deepEqual(filterVesselList(LIST, 'al').map((v) => v.id), ['7', '9']);
    assert.deepEqual(filterVesselList(LIST, 'hena').map((v) => v.id), ['9']);
    assert.deepEqual(filterVesselList(LIST, '97230').map((v) => v.id), ['12']);
    assert.deepEqual(filterVesselList(LIST, 'tanker'), [], 'vessel type text is not a name match');
  });

  it('the picked vessel name in the box does not filter the list', () => {
    assert.equal(showsPickedVessel('ALHENA', '9', 'ALHENA'), true);
    assert.equal(vesselListFilterTerm('ALHENA', '9', 'ALHENA'), '');
    assert.equal(vesselListFilterTerm('ALHENA(LBR-Oil/Chemical Tanker-9538141)', '9', 'ALHENA'), '');
    assert.equal(vesselListFilterTerm('ALH', '9', 'ALHENA'), 'ALH');
    assert.equal(vesselListFilterTerm('ALHENA', '', 'ALHENA'), 'ALHENA', 'no picked vessel yet');
  });

  it('a pasted display label searches by its IMO', () => {
    assert.equal(normalizeVesselSearchTerm('ALHENA(LBR-Oil/Chemical Tanker-9538141)'), '9538141');
    assert.equal(normalizeVesselSearchTerm('  ALHENA  '), 'ALHENA');
  });
});

describe('picker requests', () => {
  let calls;
  let realFetch;
  beforeEach(() => {
    calls = [];
    realFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      calls.push(String(url));
      return { ok: true, json: async () => ({ rows: [] }) };
    };
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('the vessel list asks for an empty query with the business type', async () => {
    await searchVessels('', { businessType: 2 });
    assert.equal(calls[0], '/api/internal-user/sopf/vessels/search?q=&businessType=2');
  });

  it('typed vessel searches are unchanged', async () => {
    await searchVessels('alh');
    assert.equal(calls[0], '/api/internal-user/sopf/vessels/search?q=alh');
  });

  it('the port first page is an empty port search', async () => {
    await searchEstimatePorts('');
    assert.equal(calls[0], '/api/internal-user/sopf/ports/search?q=');
  });
});
