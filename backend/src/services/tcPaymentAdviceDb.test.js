import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  allowedSaveStatuses,
  computeTotals,
  deleteTcPaymentAdviceOn,
  normalizeAdjRows,
  normalizeLineRows,
  receiveTcPaymentAdvicePaymentOn,
  saveTcPaymentAdviceOn,
  showsAccountLedger,
} from './tcPaymentAdviceDb.js';
import { amountInWords, formatAmount, renderTcPaymentAdvicePdf } from './tcPaymentAdvicePdfService.js';

/** Records every statement and answers by the first matching rule, otherwise an empty result. */
function fakeDb(rules = []) {
  const log = [];
  return {
    log,
    sql: () => log.map((entry) => entry.sql).join('\n'),
    async beginTransaction() { log.push({ sql: 'BEGIN', params: [] }); },
    async commit() { log.push({ sql: 'COMMIT', params: [] }); },
    async rollback() { log.push({ sql: 'ROLLBACK', params: [] }); },
    async query(sql, params = []) {
      log.push({ sql, params });
      const rule = rules.find(([pattern]) => pattern.test(sql));
      return rule ? rule[1](params) : [[]];
    },
  };
}

const flags = (creator, app1, app2) => [
  [/INNER JOIN login l ON l.LOGINID = am.LOGINID[\s\S]*HIRE_STSTMENT_CHK_APP_1/, () => [app1 ? [{ id: 9 }] : []]],
  [/INNER JOIN login l ON l.LOGINID = am.LOGINID[\s\S]*HIRE_STSTMENT_CHK_APP_2/, () => [app2 ? [{ id: 8 }] : []]],
  [/INNER JOIN login l ON l.LOGINID = am.LOGINID[\s\S]*HIRE_STSTMENT_CHK_ACC/, () => [[{ id: 7 }]]],
  [/SELECT HIRE_STSTMENT_CHK_CRETR AS flag/, () => [[{ flag: creator ? 1 : 0 }]]],
  [/SELECT HIRE_STSTMENT_CHK_APP_1 AS flag/, () => [[{ flag: 0 }]]],
  [/SELECT HIRE_STSTMENT_CHK_APP_2 AS flag/, () => [[{ flag: 0 }]]],
];

const TRIP_RULES = [
  [/FROM chartering_estimate_tc_master m/, () => [[{
    TCOUTID: 564, TC_NO: 'S260027', VESSEL_IMO_ID: 11, VESSEL_NAME: 'FUGA', CP_DATE1: '2026-02-13',
  }]]],
  [/FROM chartering_tc_estimate_slave1/, () => [[{ TC_SLAVE1ID: 652, TC_FINAL_HIERAGE_VENDOR: 'SO1098' }]]],
  [/FROM vendor_master WHERE CODE/, (params) => [[{ CODE: params[0], NAME: 'Owner', BANKING_DETAILS: 'OWNER BANK TEXT' }]]],
  [/^SELECT CONTACT_PERSON FROM login/, () => [[{ CONTACT_PERSON: 'Ada' }]]],
];

const PAYLOAD = {
  comId: '318',
  randomId: '93761',
  vendor: 'PI0013',
  invType: 'Other Payment',
  desc: 'BAINBRIDGE (OWNERS) (P and I Cost)',
  descId: 'DE0068',
  page: '1',
  status: 0,
  shipOwner: 'OB0001',
  paymentType: 'Interim',
  atten: 'Attn',
  poNo: 'S260027',
  poDate: '03-12-2026',
  incomInvoiceNo: 'INV-1',
  incomInvoiceDate: '',
  invoicedAmt: '100',
  exchangeRate: '1',
  exchangeCurrency: 'USD',
  paymentTerms: '30 days',
  description: 'Test',
  vendorBankId: '29984',
  companyBankId: '',
  paymentStatus: 'payment_payable',
  selApprovers: ['151'],
  addRows: [{ orcId: 'A1', description: 'Extra', amount: '10' }, { description: 'zero', amount: '0' }],
  subRows: [{ description: 'Less', amount: '5' }],
  adjAddRows: [{ orcId: '', fixtureNo: '', vessel: '', description: '', amount: '' }],
  adjSubRows: [{ orcId: 'B2', fixtureNo: 'S260027', vessel: '11', description: 'Adj', amount: '2.5' }],
};

const insertOf = (db) => db.log.find((entry) => /^INSERT INTO payment_tcother_master/.test(entry.sql.trim()));
const columnsOf = (entry) => entry.sql.match(/\(([^)]*)\)\s*VALUES/)[1].split(',').map((c) => c.trim()).filter((c) => c !== 'L_UP_TIME');

describe('pure rules', () => {
  it('computes Balance and Final the way getAmtForPayment does', () => {
    const totals = computeTotals({
      invoicedAmt: '1177',
      paidTotal: 100,
      addRows: [{ amount: 10 }],
      subRows: [{ amount: 5 }],
      adjAddRows: [{ amount: 3 }],
      adjSubRows: [{ amount: 2.5 }],
    });
    assert.deepEqual(totals, { invoiced: 1177, paid: 100, balance: 1077, final: 1082.5 });
  });

  it('rounds each section to 2 decimals before adding (P:567-571)', () => {
    // Legacy: 100 + (0.005).toFixed(2) + (0.005).toFixed(2) = 100 + 0.01 + 0.01 = 100.02
    const totals = computeTotals({ invoicedAmt: '100', addRows: [{ amount: 0.005 }], adjAddRows: [{ amount: 0.005 }] });
    assert.equal(totals.final, 100.02);
  });

  it('counts a negative Other line in the saved Final Amount and keeps the line', () => {
    const addRows = normalizeLineRows([{ description: 'credit', amount: '-50' }, { description: 'fee', amount: '20' }]);
    assert.equal(addRows.length, 2);
    const totals = computeTotals({ invoicedAmt: '1000', addRows });
    assert.equal(totals.final, 970);
  });

  it('keeps non-zero Other lines and drops blank adjustment rows', () => {
    assert.equal(normalizeLineRows([{ description: 'a', amount: '0' }, { description: 'b', amount: '4' }]).length, 1);
    const adj = normalizeAdjRows([{ description: '', amount: '' }, { fixtureNo: 'S260027', amount: '1' }]);
    assert.equal(adj.length, 1);
    assert.equal(adj[0].fixtureNo, 'S260027');
  });

  it('follows the Legacy button table for who may post which status', () => {
    const base = { creator: false, approver1: false, approver2: false, hasApp1: true, hasApp2: true };
    assert.deepEqual([...allowedSaveStatuses({ ...base, creator: true, draftStatus: null })].sort(), [0, 1]);
    assert.deepEqual([...allowedSaveStatuses({ ...base, creator: true, hasApp1: false, draftStatus: 2 })].sort(), [0, 4]);
    assert.deepEqual([...allowedSaveStatuses({ ...base, creator: true, hasApp1: false, hasApp2: false, draftStatus: 0 })].sort(), [0, 5]);
    assert.deepEqual([...allowedSaveStatuses({ ...base, approver1: true, draftStatus: 1 })].sort(), [2, 3]);
    assert.deepEqual([...allowedSaveStatuses({ ...base, approver2: true, draftStatus: 3 })].sort(), [4, 5]);
    // A creator cannot approve their own advice, and nobody acts on status 3 without Level 2.
    assert.equal(allowedSaveStatuses({ ...base, creator: true, draftStatus: 1 }).size, 0);
    assert.equal(allowedSaveStatuses({ ...base, approver1: true, draftStatus: 3 }).size, 0);
  });

  it('shows the Account Ledger only for test descriptions', () => {
    assert.equal(showsAccountLedger('Shipowner (Test Payment)'), true);
    assert.equal(showsAccountLedger('BAINBRIDGE (OWNERS) (Legal)'), false);
  });
});

describe('save', () => {
  it('inserts the master as Legacy stores it and the children without blank rows', async () => {
    const db = fakeDb([
      ...flags(true, true, true),
      ...TRIP_RULES,
      [/^INSERT INTO payment_tcother_master/, () => [{ insertId: 900 }]],
    ]);
    const result = await saveTcPaymentAdviceOn(db, PAYLOAD, { userId: 75 });
    assert.equal(result.paymentId, '900');
    assert.equal(result.totals.final, 102.5);

    const insert = insertOf(db);
    const cols = columnsOf(insert);
    const value = (name) => insert.params[cols.indexOf(name)];
    assert.equal(value('INV_IDENTITY'), 'Other Payment');
    assert.equal(value('VENDOR'), 'PI0013');
    assert.equal(value('RANDOMID'), '93761');
    assert.equal(value('SHORT_DESC'), 'BAINBRIDGE (OWNERS) (P and I Cost)');
    assert.equal(value('DESCID'), 'DE0068');
    assert.equal(value('FINAL_AMOUNT'), 102.5);
    assert.equal(value('AMOUNT'), 100);
    assert.equal(value('VENDOR_SLAVEID'), '29984');
    assert.equal(value('BANKINGID'), 0);
    assert.equal(value('BANKING_DETAILS'), 'OWNER BANK TEXT');
    assert.equal(value('CREATOR'), 75);
    assert.equal(value('ACC_L_CODE'), '');
    assert.equal(value('INVOICE_DATE'), '2026-12-03');
    assert.equal(value('INCOM_INVOICE_DATE'), '1970-01-01');

    const lines = db.log.filter((e) => /INSERT INTO payment_tcother_slave1/.test(e.sql));
    assert.deepEqual(lines.map((e) => e.params.slice(2, 4)), [[10, 'ADD'], [5, 'SUB']]);
    const adj = db.log.filter((e) => /INSERT INTO payment_tcother_adj/.test(e.sql));
    assert.equal(adj.length, 1);
    assert.deepEqual(adj[0].params, [900, 'Adj', 2.5, 'SUB', 'B2', 'S260027', '11']);
    assert.ok(db.log.some((e) => e.sql === 'COMMIT'));
  });

  it('subtracts every paid row and stores the company bank when the final amount is negative', async () => {
    const db = fakeDb([
      ...flags(true, true, true),
      ...TRIP_RULES,
      [/AND P_AMT IS NOT NULL/, () => [[{ PAYMENTID: 1, P_AMT: '250.00' }]]],
      [/^INSERT INTO payment_tcother_master/, () => [{ insertId: 901 }]],
    ]);
    const result = await saveTcPaymentAdviceOn(db, { ...PAYLOAD, companyBankId: '3' }, { userId: 75 });
    assert.equal(result.totals.balance, -150);
    assert.equal(result.totals.final, -147.5);
    const insert = insertOf(db);
    assert.equal(insert.params[columnsOf(insert).indexOf('BANKINGID')], 3);
  });

  it('refuses a user who may not post that status and writes nothing', async () => {
    const db = fakeDb([...flags(false, true, true), ...TRIP_RULES]);
    await assert.rejects(saveTcPaymentAdviceOn(db, PAYLOAD, { userId: 5 }), (error) => error.status === 403);
    assert.ok(!db.log.some((e) => /^(INSERT|UPDATE|DELETE)/.test(e.sql.trim())));
  });

  it('requires Level 1 approvers on Send for Approval', async () => {
    const db = fakeDb([...flags(true, true, true), ...TRIP_RULES]);
    await assert.rejects(
      saveTcPaymentAdviceOn(db, { ...PAYLOAD, status: 1, selApprovers: [] }, { userId: 75 }),
      (error) => error.status === 400 && /Level 1/.test(error.message),
    );
  });

  it('alerts the posted approvers on status 1 with the Legacy redirect and wording', async () => {
    const db = fakeDb([
      ...flags(true, true, true),
      ...TRIP_RULES,
      [/^INSERT INTO payment_tcother_master/, () => [{ insertId: 902 }]],
    ]);
    await saveTcPaymentAdviceOn(db, { ...PAYLOAD, status: 1 }, { userId: 75 });
    const alert = db.log.find((e) => /INSERT INTO alert_master/.test(e.sql));
    assert.deepEqual(alert.params.slice(1, 2), ['151']);
    assert.match(alert.params[2], /^\.\/payment_otherstc\.php\?comid=318&page=1&randomid=93761&vendor=PI0013/);
    assert.equal(alert.params[3], 'OTHER TC PAYMENT');
    assert.equal(alert.params[4], 'Ada sent Other Payment (FUGA - S260027) for Level 1 Approval');
    assert.equal(alert.params[5], 902);
  });

  it('updates an existing advice by rewriting children and keeps stored approvers after status 1', async () => {
    const existing = { PAYMENTID: 691, STATUS: 1, APPROVERS: '151', CREATOR: 140 };
    const approver1 = [
      ...flags(false, true, true).filter(([p]) => !String(p).includes('APP_1 AS flag')),
      [/SELECT HIRE_STSTMENT_CHK_APP_1 AS flag/, () => [[{ flag: 1 }]]],
    ];
    const db = fakeDb([
      ...approver1,
      ...TRIP_RULES,
      [/AND STATUS < 5/, () => [[existing]]],
    ]);
    await saveTcPaymentAdviceOn(db, { ...PAYLOAD, status: 3, selApprovers: ['999'] }, { userId: 75 });
    const update = db.log.find((e) => /^UPDATE payment_tcother_master SET\s+INVOICE_TYPE/.test(e.sql.trim()));
    assert.ok(update.params.includes('151'));
    assert.ok(!update.params.includes('999'));
    const sql = db.sql();
    assert.ok(sql.indexOf('DELETE FROM payment_tcother_slave1') < sql.indexOf('INSERT INTO payment_tcother_slave1'));
    assert.match(sql, /DELETE FROM payment_tcother_adj/);
  });
});

describe('paid entry and delete', () => {
  const MASTER = (over) => [/SELECT PAYMENTID, STATUS, PAYMENT_STATUS/, () => [[{ PAYMENTID: 5, STATUS: 5, PAYMENT_STATUS: 'payment_payable', ...over }]]];

  it('is gated by PAY_ACCESS or a management user', async () => {
    const db = fakeDb([[/SELECT PAY_ACCESS/, () => [[{ PAY_ACCESS: 0 }]]], MASTER({})]);
    await assert.rejects(
      receiveTcPaymentAdvicePaymentOn(db, 5, { amount: '10', paymentDate: '03-12-2026', remarks: 'x' }, { userId: 3 }),
      (error) => error.status === 403,
    );
  });

  it('overwrites P_AMT and the paid fields for a user with PAY_ACCESS', async () => {
    const db = fakeDb([[/SELECT PAY_ACCESS/, () => [[{ PAY_ACCESS: 1 }]]], MASTER({})]);
    const result = await receiveTcPaymentAdvicePaymentOn(
      db,
      5,
      { amount: '1,179.89', paymentDate: '06-05-2026', remarks: 'Paid', amountEx: '', upload: 'a.pdf', uploadName: 'a.pdf' },
      { userId: 3 },
    );
    assert.equal(result.amount, 1179.89);
    const update = db.log.find((e) => /^UPDATE payment_tcother_master/.test(e.sql.trim()));
    assert.deepEqual(update.params, ['Paid', 1179.89, '2026-05-06', 'a.pdf', null, 'a.pdf', 3, '5']);
  });

  it('refuses a payment on a Payment Hold advice', async () => {
    const db = fakeDb([MASTER({ PAYMENT_STATUS: 'payment_hold' })]);
    await assert.rejects(
      receiveTcPaymentAdvicePaymentOn(db, 5, { amount: '1', paymentDate: '03-12-2026', remarks: 'x' }, { userId: 1, mgmtUser: true }),
      (error) => error.status === 409,
    );
  });

  it('delete removes the lines, adjustments, alerts and master together', async () => {
    const db = fakeDb([[/SELECT PAYMENTID FROM payment_tcother_master/, () => [[{ PAYMENTID: 5 }]]]]);
    await deleteTcPaymentAdviceOn(db, 5);
    const sql = db.sql();
    for (const table of ['payment_tcother_slave1', 'payment_tcother_adj', 'alert_master', 'payment_tcother_master']) {
      assert.match(sql, new RegExp(`DELETE FROM ${table}`));
    }
    assert.equal(db.log.at(-1).sql, 'COMMIT');
  });
});

describe('PDF 79', () => {
  it('renders a PDF with the totals and the exchange-currency line', async () => {
    const buffer = await renderTcPaymentAdvicePdf({
      ownerName: 'BAINBRIDGE NAVIGATION', ownerFooter: 'Footer', ownerPhone: '1', ownerFax: '2', ownerEmail: 'a@b.c',
      invType: 'Other Payment', poNo: 'S260027', poDate: '08-04-2026', incomInvoiceDate: '', cpDate: '13-02-2026',
      vesselName: 'FUGA', payeeName: 'PAYEE', payeeAddress: 'Somewhere', ownerStreet: 'Street', ownerCity: 'City',
      paymentTerms: '30 days', amount: 1177, shortDesc: 'Short', description: 'Desc', finalAmount: 1177, exchangeRate: 0.8497,
      exchangeCurrency: 'EURO', paidRows: [{ incomInvoiceNo: 'S260027', amount: 1179.89 }],
      addAdjRows: [{ vesselName: 'FUGA', description: 'x', amount: 1 }], addRows: [], lessAdjRows: [], lessRows: [],
      bank: { rows: [{ label: 'Beneficiary Name', value: 'N' }], text: '' },
    });
    assert.equal(buffer.subarray(0, 4).toString(), '%PDF');
    assert.equal(formatAmount(1177), '1,177.00');
    assert.match(amountInWords(1177, 'USD'), /^US DOLLARS ONE THOUSAND ONE HUNDRED SEVENTY-SEVEN AND ZERO CENTS ONLY$/);
  });
});
