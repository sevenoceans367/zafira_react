import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTcRecapCalcPayload,
  buildTcRecapMasterPayload,
  saveTcRecapEdit,
  tcRecapFormFromDetail,
} from './tcRecapModel.js';
import { applySensitivityEdits, formatNumberField, sensitivityColumnView } from './tcSensitivity.js';

const TC_OUT = {
  tcOutId: 7,
  contractType: 'tcout',
  businessTypeId: '2',
  exchangeRate: '1',
  hireFixPer: '20000',
  hirePeriods: [{ delDate: '01-01-2027 00:00', reDelDate: '31-01-2027 00:00', hireRate: '20000' }],
  delRangePort: 'Fujairah',
  reDelRange: 'Singapore',
  ballastBonus: '10000',
  cveMonth: '1500',
  ilohcUsd: '5000',
  addComm: '3.75',
  brokerComm: '1.25',
  otherExpenses: [{ expenseTypeId: '1', description: 'Survey', amount: '10000', addToTotal: true }],
  calc: {},
};

const TC_IN_OUT = { ...TC_OUT, tcOutId: 8, contractType: 'tcinout', otherExpenses: [] };

test('TC Out column shows the TC Recap figures', () => {
  const view = sensitivityColumnView(tcRecapFormFromDetail(TC_OUT));
  assert.equal(view.revenue.days, 30);
  assert.equal(view.revenue.hireRate, '20000');
  assert.equal(view.revenue.delRangePort, 'Fujairah');
  // 30 d x 20,000 + BB 10,000 = 610,000; less AD 3.75% (22,875) and brokerage 1.25% (7,625) = 579,500 nett rev.
  assert.equal(view.recap.tcResults.nettRev, '579500.00');
  assert.equal(view.revenue.netHire, 569500);
  assert.equal(view.tcOutExp, 10000);
  // Total Rev 586,000 (579,500 + CVE 1,500 + ILOHC 5,000) - TC Out Exp 10,000.
  assert.equal(view.tcEarnings, 576000);
  assert.equal(view.dailyPnl, 19200);
  assert.equal(view.hireIn, null);
});

test('TC Out edits re-price Trip Schedule row 1 and the fixture fields', () => {
  const form = applySensitivityEdits(tcRecapFormFromDetail(TC_OUT), {
    'out.hireRate': '22000',
    'out.addComm': '2.5',
  });
  assert.equal(form.hireFixPer, '22000');
  assert.equal(form.hirePeriods[0].hireRate, '22000');
  assert.equal(form.addComm, '2.5');
  const view = sensitivityColumnView(form);
  // 30 x 22,000 + 10,000 = 670,000; less 2.5% (16,750) and 1.25% (8,375) = 644,875; net hire less BB = 634,875.
  assert.equal(view.revenue.netHire, 634875);
  assert.equal(view.tcEarnings, 641375);
});

test('Trip Schedule edits are ignored while Period 1 has more than one row', () => {
  const detail = {
    ...TC_OUT,
    hirePeriods: [
      { delDate: '01-01-2027 00:00', reDelDate: '16-01-2027 00:00', hireRate: '20000' },
      { delDate: '16-01-2027 00:00', reDelDate: '31-01-2027 00:00', hireRate: '21000' },
    ],
  };
  const form = applySensitivityEdits(tcRecapFormFromDetail(detail), { 'out.hireRate': '1', 'out.ballastBonus': '0' });
  assert.equal(form.hirePeriods[0].hireRate, '20000');
  assert.equal(form.ballastBonus, '0');
  const view = sensitivityColumnView(form);
  assert.equal(view.tcOutHireEditable, false);
  assert.equal(view.revenue.reDelDate, '31-01-2027 00:00');
});

test('Hire In edits go through the Hire Recap popup and feed Net Hire Exp and TC Earnings', () => {
  const base = tcRecapFormFromDetail(TC_IN_OUT);
  assert.equal(sensitivityColumnView(base).hireIn.netHireExp, 0);
  const form = applySensitivityEdits(base, { 'in.hireRate': '15000' });
  assert.equal(form.tcInExpenses.recapProvenance, 'edited');
  const view = sensitivityColumnView(form);
  // Terms prefill from TC Out: 30 x 15,000 = 450,000 + BB 10,000 = 460,000; AD 3.75% = 17,250;
  // brokerage 1.25% of 450,000 = 5,625; nett 437,125 + CVE 1,500 x 12 / 365 x 30 (1,479.45) + ILOHC 5,000.
  assert.equal(view.hireIn.netHireExp, 443604.45);
  assert.equal(view.tcEarnings, 142395.55);
  assert.equal(view.dailyPnl, 4746.52);
});

test('Hire In edits are ignored on a TC Out estimate', () => {
  const form = applySensitivityEdits(tcRecapFormFromDetail(TC_OUT), { 'in.hireRate': '15000' });
  assert.equal(sensitivityColumnView(form).tcEarnings, 576000);
});

test('re-applying the same edits to the saved estimate gives the same figures', () => {
  const edits = { 'in.hireRate': '15000', 'out.cveMonth': '1800' };
  const once = applySensitivityEdits(tcRecapFormFromDetail(TC_IN_OUT), edits);
  const reloaded = tcRecapFormFromDetail({ ...TC_IN_OUT, cveMonth: '1800', tcInExpenses: once.tcInExpenses });
  const twice = applySensitivityEdits(reloaded, edits);
  assert.equal(sensitivityColumnView(twice).tcEarnings, sensitivityColumnView(once).tcEarnings);
});

test('the save sends the edited values in both TC Recap requests', async () => {
  const form = applySensitivityEdits(tcRecapFormFromDetail(TC_IN_OUT), {
    'out.addComm': '2.5',
    'out.delRangePort': 'Jebel Ali',
    'in.hireRate': '15000',
  });
  const { payload } = buildTcRecapMasterPayload(form);
  assert.equal(payload.addComm, '2.5');
  assert.equal(payload.delRangePort, 'Jebel Ali');
  assert.equal(payload.tcInExpenses.recapProvenance, 'edited');

  const calls = [];
  const api = {
    updateTcEstimate: async (id, body) => { calls.push(['master', id, body]); },
    fetchTcEstimate: async () => ({ calc: { tcDays: '30' } }),
    saveTcCalculation: async (id, body) => { calls.push(['calc', id, body]); },
  };
  await saveTcRecapEdit('8', form, { baseContractType: 'tcinout', api });
  assert.deepEqual(calls.map(([kind, id]) => [kind, id]), [['master', '8'], ['calc', '8']]);
  const [, , master] = calls[0];
  const [, , calc] = calls[1];
  assert.equal(master.baseContractType, 'tcinout');
  assert.equal(calc.calc.addCommPct, '2.5');
  // No saved Hire Recap, so its terms prefill from TC Out, AD Comm 2.5% included: 443,604.45 + 5,750.
  assert.equal(calc.calc.tcFinalHireage, '449354.45');
  assert.equal(calc.calc.totalExp, '449354.45');
  assert.equal(calc.calc.tcDays, '30');
});

test('the calc payload keeps the TC Recap shape for a TC Out estimate', () => {
  const form = tcRecapFormFromDetail(TC_OUT);
  const { payload, hirePeriods, offHires } = buildTcRecapMasterPayload(form);
  const calc = buildTcRecapCalcPayload(form, sensitivityColumnView(form).recap, {
    existing: null,
    baseContractType: 'tcout',
    hirePeriods,
    offHires,
  });
  assert.equal(payload.tcInExpenses, undefined);
  assert.equal(calc.tcInExpenses, undefined);
  assert.equal(calc.calc.tcFinalHireage, '0');
  assert.equal(calc.calc.totalExp, '10000');
});

test('number pills read alike when not being edited: 2 decimals, empty shows 0.00', () => {
  assert.equal(formatNumberField('10000'), '10000.00');
  assert.equal(formatNumberField('19500.00'), '19500.00');
  assert.equal(formatNumberField(3.75), '3.75');
  assert.equal(formatNumberField('4'), '4.00');
  assert.equal(formatNumberField(''), '0.00');
  assert.equal(formatNumberField(null), '0.00');
  assert.equal(formatNumberField('1,500'), '1500.00');
  assert.equal(formatNumberField('abc'), 'abc');
});
