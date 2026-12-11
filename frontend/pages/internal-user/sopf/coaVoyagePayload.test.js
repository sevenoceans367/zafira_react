import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { withCoaVoyageFields } from './coaVoyagePayload.js';

describe('withCoaVoyageFields', () => {
  const base = { voyageNo: 'V1', coaSpot: '2', coaNumber: '7' };

  it('leaves non-COA estimates unchanged', () => {
    assert.equal(withCoaVoyageFields(base, {}), base);
    assert.equal(withCoaVoyageFields(base, { coaId: '', sendToOps: true, operatorId: '9' }), base);
  });

  it('Submit to Edit links the voyage to its COA without sending it to Ops', () => {
    assert.deepEqual(withCoaVoyageFields(base, { coaId: 7 }), {
      ...base,
      coaVoyageId: '7',
      coaSendToOps: false,
      operatorId: '',
    });
  });

  it('Send to Ops carries the chosen operator', () => {
    assert.deepEqual(withCoaVoyageFields(base, { coaId: '7', sendToOps: true, operatorId: 42 }), {
      ...base,
      coaVoyageId: '7',
      coaSendToOps: true,
      operatorId: '42',
    });
  });

  it('drops a stale operator when only saving', () => {
    assert.equal(withCoaVoyageFields(base, { coaId: '7', sendToOps: false, operatorId: '42' }).operatorId, '');
  });
});
