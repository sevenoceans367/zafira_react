import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAlertPlan,
  buildSpotCostLines,
  buildTcCostLine,
  checkNullVal,
  costLineIdentity,
  formatDmy,
  formatSoaNumber,
  mapCombinedSoaPayableStatus,
  mergeAttachments,
  nextSoaSerial,
  normalizeVariant,
  parseDmyToSql,
  recentWorkText,
  resolveWorkflowActions,
  validateCreatePayload,
  validateUpdatePayload,
  parseJsonArray,
  safeUploadName,
  parseKeepList,
  currencyOptionsWith,
  createFingerprint,
  settleUploads,
} from './combinedSoaPayableDb.js';

const statuses = (actions) => actions.map((a) => a.status);

test('SOA number: 4-digit padding, longer serials kept, TC prefix', () => {
  assert.equal(formatSoaNumber('spot', 6, 2026), 'SOA-0006-2026');
  assert.equal(formatSoaNumber('spot', 1234, 2026), 'SOA-1234-2026');
  assert.equal(formatSoaNumber('spot', 12345, 2026), 'SOA-12345-2026');
  assert.equal(formatSoaNumber('tc', 3, 2026), 'SOA-TC-0003-2026');
  assert.equal(nextSoaSerial(null), 1);
  assert.equal(nextSoaSerial(5), 6);
});

test('creator at 0 or 2: Submit to edit (0) and Send for Approval (1 / 3 / 5 by matrix)', () => {
  const auth = { creator: true };
  for (const status of [0, 2]) {
    assert.deepEqual(statuses(resolveWorkflowActions({ status, auth })), [0, 1]);
  }
  assert.deepEqual(statuses(resolveWorkflowActions({ status: 0, auth, hasApp1: false, hasApp2: true })), [0, 3]);
  assert.deepEqual(statuses(resolveWorkflowActions({ status: 0, auth, hasApp1: false, hasApp2: false })), [0, 5]);
  for (const status of [1, 3, 4, 5, 6]) {
    assert.deepEqual(resolveWorkflowActions({ status, auth }), [], `creator at ${status}`);
  }
});

test('Level 1 at 1 or 4: Send for Review (2), Submit & Approve (3, or 5 without Level 2)', () => {
  const auth = { approver1: true };
  assert.deepEqual(statuses(resolveWorkflowActions({ status: 1, auth })), [2, 3]);
  assert.deepEqual(statuses(resolveWorkflowActions({ status: 4, auth })), [2, 3]);
  assert.deepEqual(statuses(resolveWorkflowActions({ status: 1, auth, hasApp2: false })), [2, 5]);
  assert.deepEqual(resolveWorkflowActions({ status: 3, auth }), []);
});

test('Level 2 at 3: Send for Review (4, or 2 without Level 1), Submit & Approve (5)', () => {
  const auth = { approver2: true };
  assert.deepEqual(statuses(resolveWorkflowActions({ status: 3, auth })), [4, 5]);
  assert.deepEqual(statuses(resolveWorkflowActions({ status: 3, auth, hasApp1: false })), [2, 5]);
  assert.deepEqual(resolveWorkflowActions({ status: 1, auth }), []);
});

test('accounts at 5: Approve (6); paid and unknown users are read-only', () => {
  assert.deepEqual(statuses(resolveWorkflowActions({ status: 5, auth: { accounts: true } })), [6]);
  assert.deepEqual(resolveWorkflowActions({ status: 6, auth: { accounts: true, creator: true } }), []);
  assert.deepEqual(resolveWorkflowActions({ status: 0, auth: {} }), []);
});

test('first matching branch wins (a user with every right at 0 only gets the creator buttons)', () => {
  const all = { creator: true, approver1: true, approver2: true, accounts: true };
  const actions = resolveWorkflowActions({ status: 0, auth: all });
  assert.deepEqual(actions.map((a) => a.label), ['Submit to edit', 'Send for Approval']);
});

test('status labels and Legacy colours', () => {
  assert.deepEqual(mapCombinedSoaPayableStatus(0), { statusCode: 0, statusLabel: 'Submit to Edit', statusTone: 'danger' });
  assert.equal(mapCombinedSoaPayableStatus(1).statusTone, 'warning');
  assert.equal(mapCombinedSoaPayableStatus(3).statusTone, 'warning');
  for (const s of [2, 4, 5]) assert.equal(mapCombinedSoaPayableStatus(s).statusTone, 'danger');
  assert.deepEqual(mapCombinedSoaPayableStatus(6), { statusCode: 6, statusLabel: 'Paid', statusTone: 'success' });
});

test('dates: dd-mm-yyyy to SQL, invalid and empty to null, 1970 hidden', () => {
  assert.equal(parseDmyToSql('04-12-2026'), '2026-12-04');
  assert.equal(parseDmyToSql('4-1-2026'), '2026-01-04');
  assert.equal(parseDmyToSql('2026-12-04'), '2026-12-04');
  assert.equal(parseDmyToSql('31-02-2026'), null);
  assert.equal(parseDmyToSql(''), null);
  assert.equal(formatDmy('2026-12-04'), '04-12-2026');
  assert.equal(formatDmy('1970-01-01'), '');
  assert.equal(formatDmy(null), '');
});

test('getCheckNullVal: blank, NaN and Infinity become 0', () => {
  assert.equal(checkNullVal(''), 0);
  assert.equal(checkNullVal('NaN'), 0);
  assert.equal(checkNullVal('Infinity'), 0);
  assert.equal(checkNullVal('1,250.50'), 1250.5);
});

test('variant normalisation', () => {
  assert.equal(normalizeVariant('vc'), 'spot');
  assert.equal(normalizeVariant(''), 'spot');
  assert.equal(normalizeVariant('TC'), 'tc');
  assert.equal(normalizeVariant('other'), null);
});

test('Spot add grid: Legacy order, hidden fields and port-cost branches', () => {
  const vessel = { COMID: 2, VOYAGE_NO: '26001-10', VESSEL_NAME: 'POLYAIGOS' };
  const lines = buildSpotCostLines({
    vendorCode: 'V1',
    bunkers: [{ ...vessel, BUNKERGRADEID: 29, VENDORID: 'V1', COST: '410111.51', GRADE_NAME: 'VLSFO' }],
    brokerage: [{ ...vessel, VENDORID: 'V1', BROKAGE_AMT: '8250.00' }],
    orc: [{ ...vessel, VENDORID: 'V1', RANDOMID: 443, RAW_AMOUNT: '720.00', ORC_NAME: 'AWRP' }],
    osb: [{ ...vessel, SEL_BROK_VEN: 'V1', HIERAGE_BROKER_AMT: '100.00' }],
    ports: [{
      ...vessel,
      FROM_PORT: 10,
      TO_PORT: 20,
      FROM_PORT_NAME: 'Santos',
      FROM_PORT_COUNTRY: 'BRA',
      TO_PORT_NAME: 'Qingdao',
      TO_PORT_COUNTRY: 'CHN',
      LOAD_PORT_COST: '45000',
      PORT_COSTLP_VENDOR: 'V1',
      LP_OPA_VENDOR: 'V1',
      DP_OPA_VENDOR: 'V1',
      DISC_PORT_COST: '30000',
      PORT_COSTDP_VENDOR: 'V1',
      TRANSIT_PORT_COST: '500',
      PORT_COSTTP_VENDOR: 'V1',
      CHK_MAND: 'BP',
    }],
  });
  assert.deepEqual(lines.map((l) => l.key), ['L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'L8', 'L9']);
  assert.deepEqual(lines.map((l) => l.costType), [
    'Bunkers Nett Supply',
    'Operational Costs (Others)',
    'Operational Costs',
    'Owners Side brokerage',
    'Load Port Costs',
    'OPA FEE',
    'OPA FEE',
    'Discharge Port Costs',
    'Bunkering Port Costs',
  ]);
  assert.deepEqual(lines.map((l) => l.costDesc), [
    'VLSFO Nett',
    'Brokerage Commission',
    'AWRP',
    'OSB',
    'Santos (BRA)',
    'Santos (BRA)-OPA',
    'Qingdao (CHN)-OPA',
    'Qingdao (CHN)',
    'Santos (BRA)',
  ]);
  assert.deepEqual(
    lines.map((l) => [l.nameId, l.gradeId, l.accountType, l.port]),
    [
      ['2', '29', 'Final', ''],
      ['3', '0', 'Final', ''],
      ['3', '443', 'Final', ''],
      ['13', '1771', 'Interim', ''],
      ['5', '10', 'Final', 'Load'],
      ['5', '10', 'Final', 'Load'],
      ['5', '20', 'Final', 'Discharge'],
      ['5', '20', 'Final', 'Discharge'],
      ['5', '10', 'Final', 'Bunkering'],
    ],
  );
  assert.equal(lines[5].estimated, '');
  assert.equal(lines[0].comId, '2');
});

test('Spot port rows skip zero costs and other vendors; transit without BP is Transit', () => {
  const lines = buildSpotCostLines({
    vendorCode: 'V1',
    ports: [{
      COMID: 1,
      FROM_PORT: 10,
      TO_PORT: 20,
      LOAD_PORT_COST: '0',
      PORT_COSTLP_VENDOR: 'V1',
      DISC_PORT_COST: '100',
      PORT_COSTDP_VENDOR: 'V2',
      TRANSIT_PORT_COST: '50',
      PORT_COSTTP_VENDOR: 'V1',
      CHK_MAND: '',
    }],
  });
  assert.deepEqual(lines.map((l) => [l.costType, l.port, l.costDesc]), [['Transit Port Costs', 'Transit', ' ()']]);
});

test('TC lines: expense type labels and OSB', () => {
  const compare = { COMID: 1, TC_NO: '25002', VESSEL_NAME: 'POLYAIGOS' };
  const expense = buildTcCostLine({
    index: 1,
    compare,
    expense: { EXPENSETYPEID: 2, DESCRIPTION: 'Hold cleaning', OTHER_AMT: '3200.00', TC_SLAVE: 1, MAIN_TC_SLAVE: 7, OTHER_EXP_VENDOR: 'V1' },
  });
  assert.deepEqual(
    [expense.costType, expense.costDesc, expense.descId, expense.tcSlave, expense.mainTcSlave, expense.estimated],
    ['Shipowner', 'Hold cleaning', 'Hold cleaning', '1', '7', '3200.00'],
  );
  const osb = buildTcCostLine({
    index: 2,
    compare,
    osb: { TC_SLAVE: 1, MAIN_TC_SLAVE: 2, BRO_COMM_VENDOR: 'V1', BROKERAGE_COMM_AMT: '10.00' },
  });
  assert.deepEqual([osb.key, osb.costType, osb.costDesc, osb.descId], ['L2', 'OSB', 'Owner side Broker', 'Owner side Broker']);
  const charterer = buildTcCostLine({ index: 3, compare, expense: { EXPENSETYPEID: 1 } });
  const technical = buildTcCostLine({ index: 4, compare, expense: { EXPENSETYPEID: 3 } });
  assert.equal(charterer.costType, 'Charterer');
  assert.equal(technical.costType, 'Technical');
});

test('line identity ignores the display key and amounts', () => {
  const a = { key: 'L1', comId: '2', costType: 'Operational Costs (Others)', nameId: '3', gradeId: '0', port: '', vendor: 'V1', actual: '5' };
  const b = { ...a, key: 'L9', actual: '7' };
  assert.equal(costLineIdentity('spot', a), costLineIdentity('spot', b));
  assert.notEqual(costLineIdentity('spot', a), costLineIdentity('spot', { ...a, comId: '3' }));
  const t = { comId: '1', tcSlave: '1', mainTcSlave: '2', descId: 'X' };
  assert.notEqual(costLineIdentity('tc', t), costLineIdentity('tc', { ...t, mainTcSlave: '3' }));
});

test('create validation: vendor, date, banking, >=1 line, payment no + actual + remarks per line', () => {
  assert.deepEqual(validateCreatePayload({
    selVendor: 'V1',
    txtPaymentDate: '04-12-2026',
    selBankingDetails: '990005',
    selExchangeCurrency: 'USD',
    lines: [{ comId: '2', paymentNo: 'P1', actual: '10', remarks: 'P1' }],
  }), []);
  const errors = validateCreatePayload({ lines: [] });
  assert.ok(errors.includes('Vendor is required.'));
  assert.ok(errors.includes('Payment/SOA Date is required.'));
  assert.ok(errors.includes('Banking Details are required.'));
  assert.ok(errors.includes('Please select at least one record.'));
  const lineErrors = validateCreatePayload({
    selVendor: 'V1',
    txtPaymentDate: '04-12-2026',
    selBankingDetails: '1',
    selExchangeCurrency: 'USD',
    lines: [{ comId: '2', actual: 'abc', invoiceDate: '99-99-2026' }],
  });
  assert.deepEqual(lineErrors, [
    'Line 1: Payment No is required.',
    'Line 1: Actual Amount must be a number.',
    'Line 1: Vendor Invoice Date must be dd-mm-yyyy.',
    'Line 1: Remarks are required.',
  ]);
});

test('update validation: approvers needed for Level 1, payment status required', () => {
  const base = { txtPaymentDate: '04-12-2026', selBankingDetails: '1', selExchangeCurrency: 'USD', approvers: [], lines: [] };
  assert.deepEqual(
    validateUpdatePayload(base, { targetStatus: 1, paymentStatus: 'payment_hold' }),
    ['Please select Level 1 Approvers first.'],
  );
  assert.deepEqual(validateUpdatePayload({ ...base, approvers: ['202'] }, { targetStatus: 1, paymentStatus: 'payment_payable' }), []);
  assert.deepEqual(validateUpdatePayload(base, { targetStatus: 3, paymentStatus: 'payment_payable' }), []);
  assert.deepEqual(
    validateUpdatePayload(base, { targetStatus: 0, paymentStatus: '' }),
    ['Please choose Payment Hold or Payment Payable.'],
  );
});

test('attachments: keep the chosen stored files, append uploads', () => {
  const merged = mergeAttachments({
    storedFiles: 'a.pdf,b.pdf,c.pdf',
    storedNames: 'A,B,C',
    keep: ['a.pdf', 'c.pdf'],
    uploaded: [{ filename: 'n.pdf', originalname: 'N' }],
  });
  assert.deepEqual(merged, { files: 'a.pdf,c.pdf,n.pdf', names: 'A,C,N' });
  assert.deepEqual(mergeAttachments({ storedFiles: 'a.pdf', storedNames: 'A' }), { files: '', names: '' });
});

test('alerts follow updateCombinedSOAPayable', () => {
  const common = {
    variant: 'spot',
    soaNo: 'SOA-0006-2026',
    vendorName: 'SSY',
    userName: 'Ann',
    creatorId: 201,
    app2Users: ['75', '203'],
    accUsers: ['204'],
  };
  const l1 = buildAlertPlan({ ...common, targetStatus: 1, approvers: ['202'] });
  assert.deepEqual(l1.recipients, ['202']);
  assert.equal(l1.comments, 'Ann sent COMBINED SOA PAYABLE (SOA-0006-2026 for SSY) for Level 1 Approval');
  assert.deepEqual(buildAlertPlan({ ...common, targetStatus: 1, approvers: [] }).recipients, ['75', '203']);
  assert.deepEqual(buildAlertPlan({ ...common, targetStatus: 2 }).recipients, ['201']);
  assert.deepEqual(buildAlertPlan({ ...common, targetStatus: 4, approvers: ['202'] }).recipients, ['202']);
  assert.deepEqual(buildAlertPlan({ ...common, targetStatus: 3 }).recipients, ['75', '203']);
  const paid = buildAlertPlan({ ...common, targetStatus: 5, variant: 'tc' });
  assert.deepEqual(paid.recipients, ['204']);
  assert.equal(paid.identify, 'COMBINED SOA PAYABLE TC');
  assert.equal(paid.comments, 'Ann Approved COMBINED SOA PAYABLE TC (SOA-0006-2026 for SSY)');
});

test('recent work text matches Legacy', () => {
  assert.equal(recentWorkText('spot', 'create', 'SOA-0001-2026'), 'Combined SOA (SOA-0001-2026) Payable Created Successfully.');
  assert.equal(recentWorkText('tc', 'create', 'SOA-TC-0001-2026'), 'Combined SOA TC (SOA-TC-0001-2026) Payable Created Successfully.');
  assert.equal(recentWorkText('spot', 'update', 'SOA-0001-2026'), 'Combined SOA Payable (SOA-0001-2026) Updated Successfully.');
  assert.equal(recentWorkText('tc', 'update', 'SOA-TC-0001-2026'), 'Combined SOA Payable TC (SOA-TC-0001-2026) Updated Successfully.');
});

test('service answers 503 when no database is configured (no mock data)', async (t) => {
  const { isDbConfigured } = await import('../config.js');
  if (isDbConfigured()) {
    t.skip('database configured in this environment');
    return;
  }
  const service = await import('./combinedSoaPayableService.js');
  for (const call of [
    () => service.listCombinedSoaPayable({ variant: 'all' }),
    () => service.getGroupPaymentLookups({}),
    () => service.listGroupPaymentCostLines({ selVendor: 'V1' }),
    () => service.createGroupPayment({}),
    () => service.getGroupPaymentDetail({ soaId: 1 }),
    () => service.updateGroupPayment({ soaId: 1 }),
    () => service.reopenGroupPayment({ soaId: 1 }),
  ]) {
    await assert.rejects(call, (error) => error.status === 503);
  }
});

test('header checks: currency from the Legacy list, rate not negative, malformed lines are 400s', () => {
  const ok = { selVendor: 'V1', txtPaymentDate: '04-12-2026', selBankingDetails: '1', selExchangeCurrency: 'USD',
    lines: [{ comId: '2', paymentNo: 'P1', actual: '10', remarks: 'P1' }] };
  assert.ok(validateCreatePayload({ ...ok, selExchangeCurrency: '' }).includes('Exchange Currency is required.'));
  assert.ok(validateCreatePayload({ ...ok, selExchangeCurrency: 'XXX' }).includes('Exchange Currency is not in the list.'));
  assert.ok(validateCreatePayload({ ...ok, txtExchangeRate: '-1' }).includes('Exchange Rate cannot be negative.'));
  assert.deepEqual(validateCreatePayload({ ...ok, txtExchangeRate: '' }), []);
  assert.ok(validateCreatePayload({ ...ok, lines: [null] }).includes('Line 1 is malformed.'));
  assert.ok(validateCreatePayload({ ...ok, lines: 'x' }).includes('Cost lines are malformed.'));
  assert.ok(validateCreatePayload({ ...ok, lines: [{ ...ok.lines[0], actual: '1e20' }] })
    .includes('Line 1: Actual Amount is too large.'));
  assert.ok(validateUpdatePayload({ ...ok, lines: [null] }, { targetStatus: 0, paymentStatus: 'payment_hold' })
    .includes('Line 1 is malformed.'));
});

test('JSON array input: arrays pass, objects and bad JSON are rejected, blank is empty', () => {
  assert.deepEqual(parseJsonArray('["a"]'), ['a']);
  assert.deepEqual(parseJsonArray(''), []);
  assert.deepEqual(parseJsonArray(undefined), []);
  assert.equal(parseJsonArray('{"a":1}'), null);
  assert.equal(parseJsonArray({ a: 1 }), null);
  assert.equal(parseJsonArray('not json'), null);
});

test('upload names: commas cannot shift the stored name list', () => {
  assert.equal(safeUploadName('Invoice, Oct.pdf'), 'Invoice  Oct.pdf');
  const merged = mergeAttachments({ uploaded: [{ filename: 'x.pdf', originalname: 'a,b.pdf' }, { filename: 'y.pdf', originalname: 'c.pdf' }] });
  assert.deepEqual(merged, { files: 'x.pdf,y.pdf', names: 'a b.pdf,c.pdf' });
});

test('keepAttachments: omitted keeps all, arrays of names pass, null / blank / bad entries are rejected', () => {
  assert.equal(parseKeepList(undefined), undefined);
  assert.deepEqual(parseKeepList('[]'), []);
  assert.deepEqual(parseKeepList('["a.pdf",{"file":"b.pdf"}]'), ['a.pdf', 'b.pdf']);
  assert.deepEqual(parseKeepList(['a.pdf']), ['a.pdf']);
  assert.equal(parseKeepList(null), null);
  assert.equal(parseKeepList(''), null);
  assert.equal(parseKeepList('null'), null);
  assert.equal(parseKeepList('{"a":1}'), null);
  assert.equal(parseKeepList('[null]'), null);
  assert.equal(parseKeepList([1]), null);
});

test('currency: an older SOA keeps its stored code, a new or changed value must be in the Legacy list', () => {
  const ok = { txtPaymentDate: '04-12-2026', selBankingDetails: '1' };
  const opts = { targetStatus: 0, paymentStatus: 'payment_hold' };
  assert.deepEqual(validateUpdatePayload({ ...ok, selExchangeCurrency: 'EUR' }, { ...opts, storedCurrency: 'EUR' }), []);
  assert.ok(validateUpdatePayload({ ...ok, selExchangeCurrency: 'EUR' }, { ...opts, storedCurrency: 'USD' })
    .includes('Exchange Currency is not in the list.'));
  assert.deepEqual(validateUpdatePayload({ ...ok, selExchangeCurrency: 'EURO' }, { ...opts, storedCurrency: 'EUR' }), []);
  assert.deepEqual(currencyOptionsWith('EUR').at(-1), { id: 'EUR', name: 'EUR' });
  assert.equal(currencyOptionsWith('USD').length, currencyOptionsWith('').length);
});

test('update lines: a cost line sent twice is rejected', () => {
  const ok = { txtPaymentDate: '04-12-2026', selBankingDetails: '1', selExchangeCurrency: 'USD' };
  const errors = validateUpdatePayload({ ...ok, lines: [{ reqId: 7 }, { reqId: '7' }] }, { targetStatus: 0, paymentStatus: 'payment_hold' });
  assert.ok(errors.includes('Line 2 repeats cost line 7.'));
});

test('uploads after commit: stored files are marked kept, the rest are not', () => {
  const files = [{ filename: 'kept.pdf', path: '/nowhere/kept.pdf' }, { filename: 'loose.pdf', path: '/nowhere/loose.pdf' }];
  settleUploads(files, new Set(['kept.pdf']));
  assert.equal(files[0].committed, true);
  assert.equal(files[1].committed, undefined);
});

test('create replay fingerprint ignores the request key and field order', () => {
  const a = createFingerprint({ variant: 'tc', userId: 201, body: { requestKey: 'k1', selVendor: 'V', lines: '[1]' } });
  const b = createFingerprint({ variant: 'tc', userId: 201, body: { lines: '[1]', selVendor: 'V', requestKey: 'k2' } });
  const c = createFingerprint({ variant: 'tc', userId: 201, body: { lines: '[2]', selVendor: 'V' } });
  assert.equal(a, b);
  assert.notEqual(a, c);
});
