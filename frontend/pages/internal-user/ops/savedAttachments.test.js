import { test } from 'node:test';
import assert from 'node:assert/strict';
import { savedAttachments } from './savedAttachments.js';

test('pairs stored files with their display names and builds /api/attachment links', () => {
  assert.deepEqual(savedAttachments('1_a.pdf,2_b.eml', 'a.pdf,b.eml'), [
    { file: '1_a.pdf', name: 'a.pdf', url: '/api/attachment/1_a.pdf' },
    { file: '2_b.eml', name: 'b.eml', url: '/api/attachment/2_b.eml' },
  ]);
});

test('a blank slot does not shift the names of later files', () => {
  assert.deepEqual(savedAttachments(',a.pdf', ',Invoice A.pdf').map((x) => x.name), ['Invoice A.pdf']);
});

test('missing names fall back to the stored file name; empty input gives no items', () => {
  assert.deepEqual(savedAttachments('x.txt', '').map((x) => x.name), ['x.txt']);
  assert.deepEqual(savedAttachments('', ''), []);
  assert.deepEqual(savedAttachments(null, undefined), []);
});
