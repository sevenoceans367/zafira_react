import { test } from 'node:test';
import assert from 'node:assert/strict';
import { knownOperatorId } from './opsOperator.js';

const operators = [{ id: '126', name: 'Support' }, { id: '128', name: 'Ayrton Senna' }];

test('an Operator id with a user behind it is kept', () => {
  assert.equal(knownOperatorId('128', operators), '128');
  assert.equal(knownOperatorId(126, operators), '126');
});

test('an Operator id with no user behind it (prod USER_ID 1, or 0) shows as not picked', () => {
  assert.equal(knownOperatorId('1', operators), '');
  assert.equal(knownOperatorId(1, operators), '');
  assert.equal(knownOperatorId('0', operators), '');
});

test('empty stays empty; before the list loads the id is kept as it is', () => {
  assert.equal(knownOperatorId('', operators), '');
  assert.equal(knownOperatorId(null, operators), '');
  assert.equal(knownOperatorId('1', []), '1');
  assert.equal(knownOperatorId('1', undefined), '1');
});
