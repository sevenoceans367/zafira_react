import test from 'node:test';
import assert from 'node:assert/strict';
import { allowedSaveStatuses } from './requestPortCostDb.js';

const sorted = (set) => [...set].sort((a, b) => a - b);
const both = { hasApp1: true, hasApp2: true, sendForApprovalStatus: 1 };

test('creator: new, draft and sent-back requests can be saved (0) or sent (1)', () => {
  const auth = { ...both, creator: true };
  assert.deepEqual(sorted(allowedSaveStatuses({ currentStatus: null, auth })), [0, 1]);
  assert.deepEqual(sorted(allowedSaveStatuses({ currentStatus: 0, auth })), [0, 1]);
  assert.deepEqual(sorted(allowedSaveStatuses({ currentStatus: 2, auth })), [0, 1]);
});

test('creator cannot approve or touch a request waiting for approvers', () => {
  const auth = { ...both, creator: true };
  for (const stage of [1, 3, 4, 5]) {
    assert.deepEqual(sorted(allowedSaveStatuses({ currentStatus: stage, auth })), [], `stage ${stage}`);
  }
  assert.equal(allowedSaveStatuses({ currentStatus: null, auth }).has(5), false);
});

test('creator send status follows the matrix (4 without Level 1, 5 without approvers)', () => {
  assert.deepEqual(sorted(allowedSaveStatuses({ auth: { creator: true, sendForApprovalStatus: 4 } })), [0, 4]);
  assert.deepEqual(sorted(allowedSaveStatuses({ auth: { creator: true, sendForApprovalStatus: 5 } })), [0, 5]);
});

test('Level 1 at 1 or 4: review (2) or approve (3, or 5 without Level 2)', () => {
  const auth = { ...both, approver1: true };
  assert.deepEqual(sorted(allowedSaveStatuses({ currentStatus: 1, auth })), [2, 3]);
  assert.deepEqual(sorted(allowedSaveStatuses({ currentStatus: 4, auth })), [2, 3]);
  assert.deepEqual(sorted(allowedSaveStatuses({ currentStatus: 1, auth: { ...auth, hasApp2: false } })), [2, 5]);
  assert.deepEqual(sorted(allowedSaveStatuses({ currentStatus: 3, auth })), []);
  assert.deepEqual(sorted(allowedSaveStatuses({ currentStatus: null, auth })), []);
});

test('Level 2 at 3: review (4, or 2 without Level 1) or approve (5)', () => {
  const auth = { ...both, approver2: true };
  assert.deepEqual(sorted(allowedSaveStatuses({ currentStatus: 3, auth })), [4, 5]);
  assert.deepEqual(sorted(allowedSaveStatuses({ currentStatus: 3, auth: { ...auth, hasApp1: false } })), [2, 5]);
  assert.deepEqual(sorted(allowedSaveStatuses({ currentStatus: 1, auth })), []);
});

test('no rights: nothing can be saved', () => {
  assert.deepEqual(sorted(allowedSaveStatuses({ currentStatus: null, auth: both })), []);
});

test('TBN vendor: only Submit to edit / Send for Review, never send or approve', () => {
  assert.deepEqual(sorted(allowedSaveStatuses({ auth: { ...both, creator: true }, vendorIsTbn: true })), [0]);
  assert.deepEqual(sorted(allowedSaveStatuses({ currentStatus: 1, auth: { ...both, approver1: true }, vendorIsTbn: true })), [2]);
  assert.deepEqual(sorted(allowedSaveStatuses({ currentStatus: 3, auth: { ...both, approver2: true }, vendorIsTbn: true })), [4]);
});

test('approved requests (5) accept no save from anyone', () => {
  const auth = { ...both, creator: true, approver1: true, approver2: true };
  assert.deepEqual(sorted(allowedSaveStatuses({ currentStatus: 5, auth })), []);
});
