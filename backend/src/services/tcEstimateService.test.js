import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  __resetTcMockStoreForTests,
  createTcEstimate,
  deleteTcEstimate,
  getTcCompareEstimates,
  getTcDecisionChartDetails,
  getTcEstimate,
  getTcLookups,
  listTcDecisionCharts,
  listTcEstimates,
  saveTcCalculation,
  sendTcEstimatesToOps,
  submitTcDecisionChart,
  updateTcEstimate,
} from './tcEstimateService.js';

describe('tcEstimateService mock lifecycle', () => {
  beforeEach(() => {
    __resetTcMockStoreForTests();
  });

  it('returns lookups and lists Dry business type by default', async () => {
    const lookups = await getTcLookups();
    assert.ok(Array.isArray(lookups.vessels));
    assert.ok(lookups.vessels.length >= 1);

    const list = await listTcEstimates({ selBType: '3', page: 1, pageSize: 10 });
    assert.equal(list.businessType, '3');
    assert.ok(list.recordsTotal >= 1);
    assert.equal(list.records[0].vesselName, 'Atlantic Star');
    assert.equal(list.records[0].canCompare, true);
    assert.ok(list.stats);
    assert.equal(typeof list.stats.openTrade, 'number');
    assert.equal(list.stats.vesselsOnWater, list.recordsTotal);
  });

  it('supports create, update, calculate, compare, finalize, and delete', async () => {
    const created = await createTcEstimate({
      businessTypeId: '3',
      vesselImoId: '100',
      vesselType: 'Capesize',
      tcNo: 'TC-TEST-99',
      cpDate: '20-01-2026',
      delRangePort: 'Singapore',
      reDelRange: 'Qingdao',
      hireFixPer: '12000',
      exchangeRate: '1',
      addComm: '1',
      brokerComm: '1',
      period: '20',
    });
    assert.equal(created.msg, 0);
    assert.ok(created.tcOutId);

    const updated = await updateTcEstimate(created.tcOutId, {
      tcNo: 'TC-TEST-99A',
      hireFixPer: '12500',
      vesselImoId: '100',
      delRangePort: 'Singapore',
      reDelRange: 'Qingdao',
      foConsLdg: '2.5',
      doConsIdle: '0.5',
      broCommPayable: 'Charterer',
      addComm: '1.25',
      brokerComm: '1.25',
      balticRate: '11.2',
    });
    assert.equal(updated.msg, 0);

    const detailBeforeCalc = await getTcEstimate(created.tcOutId);
    assert.equal(detailBeforeCalc.tcNo, 'TC-TEST-99A');
    assert.equal(detailBeforeCalc.hireFixPer, '12500');
    assert.equal(detailBeforeCalc.foConsLdg, '2.5');
    assert.equal(detailBeforeCalc.doConsIdle, '0.5');
    assert.equal(detailBeforeCalc.broCommPayable, 'Charterer');
    assert.equal(detailBeforeCalc.balticRate, '11.2');
    assert.ok(detailBeforeCalc.vesselName);

    const calc = await saveTcCalculation(created.tcOutId, {
      calc: {
        tcDays: '20',
        utilisationDays: '20',
        dailyGrossHire: '12500',
        addCommPct: '1',
        brokerCommPct: '1',
        cve: '500',
        lessOffHire: '0',
        otherIncome: '0',
        totalExp: '10000',
        delHfoMt: '100',
        delHfoUsd: '400',
        delMgoMt: '10',
        delMgoUsd: '700',
        reDelHfoMt: '80',
        reDelHfoUsd: '410',
        reDelMgoMt: '8',
        reDelMgoUsd: '710',
      },
      otherIncome: [],
      otherExpenses: [{ description: 'Agency', amount: '10000', addToTotal: true }],
      offHires: [],
    });
    assert.equal(calc.msg, 0);
    assert.ok(Number(calc.calc.totalRev) > 0);

    const list = await listTcEstimates({ selBType: '3', search: 'TC-TEST-99A' });
    const row = list.records.find((r) => String(r.tcOutId) === String(created.tcOutId));
    assert.ok(row);
    assert.equal(row.canCompare, true);

    const compare = await getTcCompareEstimates([created.tcOutId, 2001]);
    assert.ok(compare.count >= 1);

    const submitted = await submitTcDecisionChart({
      finalId: created.tcOutId,
      candidates: [
        { tcOutId: created.tcOutId, remarks: 'Preferred' },
        { tcOutId: 2001, remarks: 'Backup' },
      ],
    });
    assert.equal(submitted.msg, 0);
    assert.ok(submitted.message);

    const after = await getTcEstimate(created.tcOutId);
    assert.ok(after.comId);

    const charts = await listTcDecisionCharts({ page: 1, pageSize: 10 });
    assert.ok(charts.recordsTotal >= 1);
    assert.equal(String(charts.records[0].tcOutId), String(created.tcOutId));

    const chartDetails = await getTcDecisionChartDetails(submitted.message);
    assert.equal(chartDetails.message, submitted.message);
    assert.ok(chartDetails.fixtures.length >= 1);
    assert.equal(
      String(chartDetails.fixtures.find((fixture) => fixture.isFinal)?.tcOutId),
      String(created.tcOutId),
    );
    assert.equal(
      chartDetails.fixtures.find((fixture) => String(fixture.tcOutId) === String(created.tcOutId))?.remarks,
      'Preferred',
    );

    const deleted = await deleteTcEstimate(created.tcOutId);
    assert.equal(deleted.msg, 2);
    const missing = await getTcEstimate(created.tcOutId);
    assert.equal(missing, null);
  });

  it('requires final selection for decision chart submit', async () => {
    await assert.rejects(
      () => submitTcDecisionChart({ candidates: [{ tcOutId: 2001 }] }),
      /Final selection/,
    );
  });

  it('rejects stale fixture update before mutating master fields', async () => {
    const created = await createTcEstimate({
      businessTypeId: '3',
      vesselImoId: '100',
      tcNo: 'TC-STALE-1',
      hireFixPer: '10000',
    });
    await saveTcCalculation(created.tcOutId, {
      contractType: 'tcinout',
      baseContractType: 'tcout',
      calc: { tcDays: '10', dailyGrossHire: '10000', totalExp: '0' },
      tcInExpenses: {
        recapProvenance: 'edited',
        finalHireage: '1000.00',
        hires: [{ randomId: 'x', nettHireage: '1000', cveAmt: '0' }],
        deliveryBunkers: [],
        redeliveryBunkers: [],
        offHires: [],
        ilohc: '0',
        awrpCost: '0',
      },
    });
    const before = await getTcEstimate(created.tcOutId);
    assert.equal(before.contractType, 'tcinout');
    await assert.rejects(
      () => updateTcEstimate(created.tcOutId, {
        baseContractType: 'tcout',
        tcNo: 'TC-STALE-MUTATED',
      }),
      (err) => err.status === 409,
    );
    const after = await getTcEstimate(created.tcOutId);
    assert.equal(after.tcNo, before.tcNo);
    assert.notEqual(after.tcNo, 'TC-STALE-MUTATED');
    assert.equal(after.contractType, 'tcinout');
    await deleteTcEstimate(created.tcOutId);
  });

  it('sends a TC estimate straight to Ops with FIXED set', async () => {
    const created = await createTcEstimate({
      businessTypeId: '3',
      vesselImoId: '1001',
      vesselName: 'Ops Direct',
      tcNo: 'TC-OPS-1',
      hireFixPer: '10000',
      exchangeRate: '1',
    });
    await saveTcCalculation(created.tcOutId, {
      calc: { tcDays: 10, dailyGrossHire: '10000', totalRev: '100000' },
      hirePeriods: [],
      otherIncome: [],
      otherExpenses: [],
      offHires: [],
    });

    const sent = await sendTcEstimatesToOps([created.tcOutId]);
    assert.equal(sent.msg, 0);
    assert.equal(sent.fixtures.length, 1);
    assert.ok(sent.fixtures[0].comId);
    assert.ok(sent.fixtures[0].message);

    const detail = await getTcEstimate(created.tcOutId);
    assert.ok(detail.comId);

    const list = await listTcEstimates({ selBType: '3', search: 'TC-OPS-1' });
    const row = list.records.find((r) => String(r.tcOutId) === String(created.tcOutId));
    assert.ok(row);
    assert.equal(row.sentToDecisionChart, true);
    assert.equal(row.canCompare, false);
    assert.equal(row.compareLabel, 'Sent to Ops');

    await assert.rejects(
      () => sendTcEstimatesToOps([created.tcOutId]),
      /already sent to Ops/,
    );

    await deleteTcEstimate(created.tcOutId);
  });
});

describe('getTcEstimate trip selector', () => {
  beforeEach(() => {
    __resetTcMockStoreForTests();
  });

  it('loads the estimate when no trip is asked for', async () => {
    const detail = await getTcEstimate('2001', { slave1Id: '' });
    assert.ok(detail);
  });

  it('404s a trip the estimate does not have instead of returning the estimate', async () => {
    await assert.rejects(
      () => getTcEstimate('2001', { slave1Id: '999' }),
      (error) => error.status === 404 && /TC trip not found/.test(error.message),
    );
  });

  it('400s a repeated or non-numeric trip ID before any lookup', async () => {
    for (const slave1Id of [['11', '12'], 'abc', '11,12', { id: 11 }]) {
      await assert.rejects(
        () => getTcEstimate('2001', { slave1Id }),
        (error) => error.status === 400 && /single trip ID/.test(error.message),
        `slave1Id ${JSON.stringify(slave1Id)}`,
      );
    }
  });
});

describe('TC Recap Date (TC_DATE)', () => {
  beforeEach(() => {
    __resetTcMockStoreForTests();
  });

  const todayDmy = () => {
    const now = new Date();
    return `${String(now.getDate()).padStart(2, '0')}-${String(now.getMonth() + 1).padStart(2, '0')}-${now.getFullYear()}`;
  };

  it('a create without a Date stores today, as Bainbridge addtcestimate.php does', async () => {
    const created = await createTcEstimate({ vesselImoId: '100', tcNo: 'TC-DATE-1', tcDate: '' });
    assert.equal((await getTcEstimate(created.tcOutId)).tcDate, todayDmy());
  });

  it('a posted Date is stored, and an update without one keeps it', async () => {
    const created = await createTcEstimate({ vesselImoId: '100', tcNo: 'TC-DATE-2', tcDate: '05-12-2026' });
    assert.equal((await getTcEstimate(created.tcOutId)).tcDate, '05-12-2026');
    await updateTcEstimate(created.tcOutId, { tcDate: '07-12-2026' });
    assert.equal((await getTcEstimate(created.tcOutId)).tcDate, '07-12-2026');
    await updateTcEstimate(created.tcOutId, { tcDate: '' });
    assert.equal((await getTcEstimate(created.tcOutId)).tcDate, '07-12-2026');
  });

  it('refuses a Date that does not exist', async () => {
    await assert.rejects(() => createTcEstimate({ vesselImoId: '100', tcNo: 'TC-DATE-3', tcDate: '31-02-2026' }),
      (e) => e.status === 400 && /"31-02-2026" is not a valid date/.test(e.message));
  });
});
