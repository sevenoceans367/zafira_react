import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { dailyPositionsSampleReport, isDailyPositionsSampleEnabled } from './dailyPositionsSample.js';
import { getReport } from './reportsService.js';

describe('Daily Positions sample data switch (DAILY_POSITIONS_SAMPLE_DATA)', () => {
  it('is on unless the variable turns it off', () => {
    assert.equal(isDailyPositionsSampleEnabled({}), true);
    assert.equal(isDailyPositionsSampleEnabled({ DAILY_POSITIONS_SAMPLE_DATA: '' }), true);
    assert.equal(isDailyPositionsSampleEnabled({ DAILY_POSITIONS_SAMPLE_DATA: '1' }), true);
    for (const off of ['0', 'false', 'FALSE', 'off', 'no', ' 0 ']) {
      assert.equal(isDailyPositionsSampleEnabled({ DAILY_POSITIONS_SAMPLE_DATA: off }), false, off);
    }
  });

  it('serves the 14 sample vessels: 10 under VC and 4 under COA, none twice', () => {
    const vc = dailyPositionsSampleReport({ selVoyageType: 'VC' });
    const coa = dailyPositionsSampleReport({ selVoyageType: 'COA' });
    assert.equal(vc.records.length, 10);
    assert.equal(coa.records.length, 4);
    assert.ok(coa.records.every((row) => row.contractType === 'coa'));
    assert.ok(vc.records.every((row) => row.contractType !== 'coa'));
    const ids = [...vc.records, ...coa.records].map((row) => row.id);
    assert.equal(new Set(ids).size, 14);
    assert.equal(vc.sample, true);
  });

  it('keeps the live report shape: every field the page and the map popup read', () => {
    const report = dailyPositionsSampleReport({});
    assert.deepEqual(Object.keys(report), ['records', 'recordsTotal', 'operators', 'operatorTotal', 'isMgmtUser', 'sample']);
    assert.deepEqual(Object.keys(report.records[0]), [
      'id', 'comId', 'status', 'srNo', 'contractType', 'vesselName', 'charterer', 'shipper', 'owner',
      'cargo', 'broker', 'disPorts', 'laycan', 'nomVoyage', 'operator', 'port', 'eta', 'qty', 'agent',
      'demRate', 'remarks',
    ]);
    assert.deepEqual(report.records[0], {
      id: 'sample-load-towards-1',
      comId: '',
      status: 'load-towards',
      srNo: 1,
      contractType: 'spot',
      vesselName: 'BALTIC',
      charterer: 'Rubis Energie SAS',
      shipper: 'Bagadiya Brothers Pvt Ltd',
      owner: 'Cosmoship Management SA',
      cargo: 'Palm Fatty Acid Distillate (PFAD)',
      broker: 'Scorpio Kamsarmax Pool Ltd',
      disPorts: 'Fos (FRA)',
      laycan: '21-Sep/23-Sep-2026',
      nomVoyage: '26-017/Baltic3',
      operator: 'Oreanna Acosta A.',
      port: 'Odessa (UKR)',
      eta: '21-Sep-2026 06:00',
      qty: '10200',
      agent: 'ACF Trade SA',
      demRate: '12500',
      remarks: 'NOR tendered on arrival',
    });
  });

  it('leaves discharge ports blank where the sample has none, so the map popup shows the port alone', () => {
    const stellar = dailyPositionsSampleReport({}).records.find((row) => row.vesselName === 'STELLAR HORIZON');
    assert.equal(stellar.disPorts, '');
    assert.equal(stellar.port, 'Fujairah (UAE)');
  });

  it('numbers rows within each section and counts vessels per operator', () => {
    const report = dailyPositionsSampleReport({ selVoyageType: 'VC' });
    for (const status of ['load-towards', 'load-at', 'disch-towards', 'disch-at']) {
      const numbers = report.records.filter((row) => row.status === status).map((row) => row.srNo);
      assert.deepEqual(numbers, numbers.map((_, index) => index + 1), status);
    }
    assert.equal(report.operatorTotal, 10);
    assert.equal(report.operators.reduce((sum, op) => sum + op.count, 0), 10);
    assert.equal(report.operators.find((op) => op.name === 'Oreanna Acosta A.').count, 6);
  });

  it('applies the business type filter (2 Tankers, 3 Dry, 1 Gas)', () => {
    assert.equal(dailyPositionsSampleReport({ selVoyageType: 'VC', selBType: '2' }).records.length, 6);
    assert.equal(dailyPositionsSampleReport({ selVoyageType: 'VC', selBType: '1' }).records.length, 4);
    assert.equal(dailyPositionsSampleReport({ selVoyageType: 'VC', selBType: '3' }).records.length, 0);
    assert.equal(dailyPositionsSampleReport({ selVoyageType: 'COA', selBType: '3' }).records.length, 4);
  });

  it('getReport serves the sample vessels by default and stops when the variable is 0', async (t) => {
    const before = process.env.DAILY_POSITIONS_SAMPLE_DATA;
    t.after(() => {
      if (before === undefined) delete process.env.DAILY_POSITIONS_SAMPLE_DATA;
      else process.env.DAILY_POSITIONS_SAMPLE_DATA = before;
    });
    delete process.env.DAILY_POSITIONS_SAMPLE_DATA;
    const on = await getReport('daily-position-report', { selVoyageType: 'VC' });
    assert.equal(on.sample, true);
    assert.equal(on.records.length, 10);
    process.env.DAILY_POSITIONS_SAMPLE_DATA = '0';
    const off = await getReport('daily-position-report', { selVoyageType: 'VC' });
    assert.notEqual(off.sample, true);
    assert.ok(off.records.every((row) => !String(row.id).startsWith('sample-')));
  });
});
