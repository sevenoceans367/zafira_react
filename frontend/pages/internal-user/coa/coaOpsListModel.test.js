import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { coaOpsRowMove, coaOpsYearRange, fetchAllPages } from './coaOpsListModel.js';

describe('coaOpsYearRange', () => {
  it('All Years sends no date range', () => {
    assert.deepEqual(coaOpsYearRange('all'), {});
    assert.deepEqual(coaOpsYearRange(''), {});
  });

  it('a year becomes 1 Jan to 31 Dec', () => {
    assert.deepEqual(coaOpsYearRange('2026'), { fromDate: '2026-01-01', toDate: '2026-12-31' });
  });
});

describe('coaOpsRowMove', () => {
  it('follows the row, not the tab', () => {
    assert.equal(coaOpsRowMove({ canMoveToPostOps: true, canMoveToHistory: false }), 'postops');
    assert.equal(coaOpsRowMove({ canMoveToPostOps: false, canMoveToHistory: true }), 'history');
    assert.equal(coaOpsRowMove({ canMoveToPostOps: false, canMoveToHistory: false }), null);
  });
});

describe('fetchAllPages', () => {
  const serverWith = (count) => {
    const all = Array.from({ length: count }, (_, i) => ({ comId: i + 1 }));
    const calls = [];
    const fetchPage = async ({ page, pageSize, ...rest }) => {
      calls.push({ page, pageSize, ...rest });
      const start = (page - 1) * pageSize;
      return { records: all.slice(start, start + pageSize), recordsTotal: count, canCompareSheets: true };
    };
    return { fetchPage, calls };
  };

  it('201 rows: reads a second page so the oldest row is not dropped', async () => {
    const { fetchPage, calls } = serverWith(201);
    const result = await fetchAllPages(fetchPage, { status: '4' }, 200);
    assert.equal(result.records.length, 201);
    assert.equal(result.records[200].comId, 201);
    assert.equal(result.recordsTotal, 201);
    assert.equal(result.canCompareSheets, true);
    assert.deepEqual(calls.map((c) => [c.page, c.pageSize, c.status]), [[1, 200, '4'], [2, 200, '4']]);
  });

  it('stops after one call when everything fits', async () => {
    const { fetchPage, calls } = serverWith(3);
    const result = await fetchAllPages(fetchPage, {}, 200);
    assert.equal(result.records.length, 3);
    assert.equal(calls.length, 1);
  });

  it('stops on an empty page even if the total says more', async () => {
    const fetchPage = async ({ page }) => ({ records: page === 1 ? [{ comId: 1 }] : [], recordsTotal: 5 });
    const result = await fetchAllPages(fetchPage, {}, 1);
    assert.equal(result.records.length, 1);
  });
});
