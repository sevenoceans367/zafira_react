import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  allowedStatuses,
  computeHireInvoiceTotals,
  costRule,
  dbCancelTcHireInvoice,
  dbDeleteTcHireInvoice,
  dbReceiveTcHireInvoicePayment,
  dbSaveTcHireInvoice,
  nextInvoiceNumber,
} from './hireInvoiceTcDb.js';

/** Records every statement; answers by the first matching rule, otherwise an empty result. */
function fakePool(rules = []) {
  const log = [];
  const db = {
    log,
    sql: () => log.map((entry) => entry.sql).join('\n'),
    async beginTransaction() { log.push({ sql: 'BEGIN', params: [] }); },
    async commit() { log.push({ sql: 'COMMIT', params: [] }); },
    async rollback() { log.push({ sql: 'ROLLBACK', params: [] }); },
    release() {},
    async getConnection() { return db; },
    async query(sql, params = []) {
      const text = sql.replace(/\s+/g, ' ').trim();
      log.push({ sql: text, params });
      const rule = rules.find(([pattern]) => pattern.test(text));
      return rule ? rule[1](params, text) : [[]];
    },
  };
  return db;
}

const fugaHire = {
  periods: [{ rate: 13500, from: '03-03-2026 18:36', to: '18-03-2026 18:36' }],
  totalTcHire: 3017482.55,
  cveMonth: '1500',
  addrCommPer: '3.75',
  chkDelivery: true,
  bunkerDelRows: [
    { bunkerId: '29', qty: '676.19', price: '500' },
    { bunkerId: '23', qty: '55.32', price: '680' },
  ],
  surveyRows: [{ description: 'Joint On-Hire Survey', amount: 450, chkOwnerAcc: false }],
  tax: { applicable: 2, type: 1 },
};

describe('Legacy getFullClaculation parity (FUGA invoices)', () => {
  it('reproduces invoice 990: 15 days, CVE on a 30-day month, delivery bunkers, survey, address commission', () => {
    const t = computeHireInvoiceTotals(fugaHire);
    assert.equal(t.totalHire, 202500);
    assert.equal(t.cveAmount, 750);
    assert.equal(t.addrCommAmount, 7593.75);
    assert.equal(t.finalAmount, 570918.85);
    assert.equal(t.netPayable, 570918.85);
    assert.equal(t.periods[0].invDays, 15);
  });

  it('reproduces invoice 1022: off-hire days leave the period, off-hire bunkers are deducted, earlier receipts reduce the payable', () => {
    const t = computeHireInvoiceTotals({
      ...fugaHire,
      periods: [{ rate: 13500, from: '03-03-2026 18:36', to: '02-05-2026 18:36' }],
      chkOffhire: true,
      offhireRows: [{
        reason: 'HOLD FAILURE',
        offFrom: '11-03-2026 13:30',
        offTo: '16-03-2026 11:30',
        percent: '100',
        rate: '13500',
        bunkers: [{ bunkerId: '29', qty: '43.89', price: '500' }, { bunkerId: '23', qty: '0.5', price: '680' }],
      }],
      prevPAmt: 570908.58 + 109337.57 + 195645.98,
      prevUsdAmt: 570918.85 + 195666.52 + 195645.98,
    });
    assert.equal(t.offhireRows[0].days, 4.91667);
    assert.equal(t.periods[0].invDays, 55.08333);
    assert.equal(t.totalHire, 743624.96);
    assert.equal(t.ownersBunkerAmount, 22285);
    assert.equal(t.finalAmount, 1071470.79);
    assert.equal(t.netPayable, 195578.66);
  });

  it('ignores an off-hire row whose per-day rate does not match the period rate', () => {
    const t = computeHireInvoiceTotals({
      ...fugaHire,
      chkOffhire: true,
      offhireRows: [{ reason: 'X', offFrom: '05-03-2026 00:00', offTo: '07-03-2026 00:00', percent: '100', rate: '9999' }],
    });
    assert.equal(t.periods[0].invDays, 15);
  });

  it('applies GST on the final amount before previous payments, and VAT when VAT is selected', () => {
    const gst = computeHireInvoiceTotals({
      ...fugaHire, tax: { applicable: 1, type: 1, sgst: '5', cgst: '5', igst: '0' },
    });
    assert.equal(gst.sgstAmount, 28545.94);
    assert.equal(gst.netPayable, 570918.85 + 28545.94 * 2);
    const vat = computeHireInvoiceTotals({ ...fugaHire, tax: { applicable: 1, type: 2, vat: '10' } });
    assert.equal(vat.vatAmount, 57091.89);
    assert.equal(vat.netPayable, 628010.73);
  });

  it('counts a trailing PA0001 adjustment as Previous Adjustment, not as an ordinary adjustment', () => {
    const t = computeHireInvoiceTotals({
      ...fugaHire,
      adjAddRows: [{ orcId: 'PA0001', amount: 1000 }],
      adjSubRows: [{ orcId: 'PA0001', amount: 250 }],
    });
    assert.equal(t.hasPreviousAdjustment, true);
    assert.equal(t.previousAdjustment, 750);
    assert.equal(t.finalAmount, 570918.85);
    assert.equal(t.payableAfterPreviousAdjustment, 571668.85);
  });

  it('flags a negative payable so the vendor bank is used', () => {
    const t = computeHireInvoiceTotals({ ...fugaHire, prevPAmt: 600000 });
    assert.ok(t.netPayable < 0);
  });
});

describe('Legacy rules', () => {
  it('picks the cost-type value rule from the TC number and the UAE ports', () => {
    assert.equal(costRule('S260027', 'UAE', 'UAE'), 'laser');
    assert.equal(costRule('U260027', 'FUJAIRAH UAE', 'UAE'), 'laser');
    assert.equal(costRule('U260027', 'FUJAIRAH UAE', 'SINGAPORE'), 'zr');
    assert.equal(costRule('U260027', 'SINGAPORE', 'UAE'), 'zr');
    assert.equal(costRule('U260027', 'SINGAPORE', 'JAPAN'), 'os');
  });

  it('numbers invoices TC_NO + H + last number + 1', async () => {
    const none = fakePool();
    assert.equal(await nextInvoiceNumber(none, 'S260027', '318'), 'S260027H1');
    const some = fakePool([[/FROM invoice_tchire_master/, () => [[{ INVOICE_NO: 'S260027H15' }]]]]);
    assert.equal(await nextInvoiceNumber(some, 'S260027', '318'), 'S260027H16');
    assert.match(some.sql(), /INVOICE_TYPE != 'PFHS'/);
  });

  it('maps the approval buttons to the statuses the user may save', () => {
    const creator = { creator: true, sendForApprovalStatus: 1, hasApp1: true, hasApp2: true };
    assert.deepEqual(allowedStatuses(null, creator), [0, 1]);
    assert.deepEqual(allowedStatuses(2, creator), [0, 1]);
    assert.deepEqual(allowedStatuses(1, creator), []);
    const l1 = { approver1: true, hasApp1: true, hasApp2: true };
    assert.deepEqual(allowedStatuses(1, l1), [2, 3]);
    assert.deepEqual(allowedStatuses(4, { approver1: true, hasApp2: false }), [2, 5]);
    const l2 = { approver2: true, hasApp1: true, hasApp2: true };
    assert.deepEqual(allowedStatuses(3, l2), [4, 5]);
    assert.deepEqual(allowedStatuses(3, { approver2: true, hasApp1: false }), [2, 5]);
  });
});

const ctxRules = [
  [/FROM chartering_estimate_tc_master/, () => [[{
    TCOUTID: 564, TC_NO: 'S260027', VESSEL_IMO_ID: 1813, CP_DATE1: '2026-02-13', DEL_RANGE_PORT: 'X', RE_DEL_RANGE: 'Y',
  }]]],
  [/FROM vessel_imo_master/, () => [[{ VESSEL_NAME: 'FUGA' }]]],
  [/FROM chartering_tc_estimate_slave1 WHERE TCOUTID = \? AND RANDOMID/, () => [[{
    TC_SLAVE1ID: 652, RANDOMID: 93761, TTL_REV_VENDOR: 'CH1058', NETT_REV_EST: '3017482.55', EXCHANGE_RATE: '1', EXCHANGE_CURRENCY: 'USD', DAILY_GROSS_HIRE_EST: '13500', BALLAST_BONUS_AMT: '0',
  }]]],
  [/SELECT TC_SLAVE1ID FROM chartering_tc_estimate_slave1/, () => [[{ TC_SLAVE1ID: 652 }]]],
  [/FROM chartering_estimate_tc_slave8/, () => [[{
    TC_SLAVE8ID: 1, TC_SLAVE1ID: 652, RANDOMID: 94867, HIRE_DAYS: '232.2257', HIRE_RATE: '13500', DEL_DATE: '2026-03-03 18:36:00', RE_DEL_DATE: '2026-10-22 00:01:00',
  }]]],
  [/FROM vendor_master WHERE CODE/, () => [[{ CODE: 'CH1058', NAME: 'ARROWCOM', VENDORID: 2873 }]]],
  [/FROM approval_matrix WHERE MCOMPANYID = \? AND LOGINID/, () => [[{ flag: 1 }]]],
  [/SELECT am\.LOGINID AS id, l\.CONTACT_PERSON/, () => [[{ id: 75, name: 'L1' }]]],
  [/SELECT am\.LOGINID AS id FROM approval_matrix/, () => [[{ id: 75 }]]],
  [/NET_PAYABLE_TAX, EXCHANGE_RATE, P_AMT FROM invoice_tchire_master/, () => [[]]],
  [/^INSERT INTO invoice_tchire_master/, () => [{ insertId: 2001 }]],
  [/^INSERT INTO invoice_tchire_slave4/, () => [{ insertId: 7 }]],
];

const savePayload = (extra = {}) => ({
  comId: '318',
  randomId: '93761',
  status: 0,
  invoiceType: 'Interim',
  invoiceNo: 'S260027H16',
  invoiceDate: '03-12-2026',
  dueDate: '10-12-2026',
  exchangeRate: '1',
  exchangeDate: '03-12-2026',
  exchangeCurrency: 'USD',
  paymentTerms: 'IMMEDIATE',
  attn: 'Attn',
  shipOwner: 'OB0001',
  paymentStatus: 'payment_payable',
  cveMonth: '1500',
  addrCommPer: '3.75',
  hireRows: [{ randomId: '94867', to: '18-03-2026 18:36' }],
  surveyRows: [{ description: 'Joint On-Hire Survey', amount: 450, chkOwnerAcc: false }],
  holdRows: [{ description: '', amount: 0 }],
  adjAddRows: [{ orcId: '', fixtureNo: '', vessel: '', description: '', amount: '' }],
  adjSubRows: [],
  tax: { applicable: 2, type: 1 },
  selApprovers: ['75'],
  finalAmount: 1,
  netPayable: 1,
  ...extra,
});

describe('save', () => {
  it('recomputes totals on the server and writes the columns other pages read as Legacy does', async () => {
    const pool = fakePool(ctxRules);
    const result = await dbSaveTcHireInvoice(savePayload(), { userId: '1', pool });
    assert.equal(result.invoiceId, '2001');
    assert.equal(result.totals.finalAmount, 202500 + 750 - 450 - 7593.75);

    const insert = pool.log.find((e) => /^INSERT INTO invoice_tchire_master/.test(e.sql));
    const cols = insert.sql.match(/\(([^)]*)\) VALUES/)[1].split(',').map((c) => c.trim());
    const value = (name) => insert.params[cols.indexOf(name)];
    assert.equal(value('RANDOMID'), '93761');
    assert.equal(value('STATUS'), 0);
    assert.equal(value('INVOICE_TYPE'), 'Interim');
    assert.equal(value('FINAL_AMOUNT'), 202500 + 750 - 450 - 7593.75, 'client total is ignored');
    assert.equal(value('NET_PAYABLE_TAX'), 202500 + 750 - 450 - 7593.75);
    assert.equal(value('HIRE_DAYS'), 0, 'Legacy never stores master HIRE_DAYS');
    assert.equal(value('HIRE_FROM_DATE'), '1970-01-01 00:00:00');
    assert.equal(value('CREATOR'), '1');

    const salve = pool.log.find((e) => /^INSERT INTO invoice_tchire_hire_salve/.test(e.sql));
    assert.deepEqual(salve.params, ['652', '2026-03-03 18:36:00', '2026-03-18 18:36:00', 15, 202500, '94867', 13500, 2001]);
    assert.match(pool.sql(), /INSERT INTO invoice_tchire_slave5/);
  });

  it('does not persist blank adjustment or hold rows, and rejects half-filled adjustments', async () => {
    const pool = fakePool(ctxRules);
    await dbSaveTcHireInvoice(savePayload(), { userId: '1', pool });
    assert.doesNotMatch(pool.sql(), /INSERT INTO invoice_tchire_adj/);
    assert.ok(!pool.log.some((e) => /INSERT INTO invoice_tchire_slave1/.test(e.sql) && e.params.includes('HOLD_CLEANING')));

    await assert.rejects(
      dbSaveTcHireInvoice(savePayload({ adjAddRows: [{ orcId: 'X', fixtureNo: '', vessel: '', amount: '5' }] }), { userId: '1', pool: fakePool(ctxRules) }),
      /Please select all the fields in Adjustment/,
    );
  });

  it('refuses a status the user has no button for', async () => {
    await assert.rejects(
      dbSaveTcHireInvoice(savePayload({ status: 5 }), { userId: '1', pool: fakePool(ctxRules) }),
      (error) => error.status === 403,
    );
  });

  it('requires a Level 1 approver when sending for approval', async () => {
    await assert.rejects(
      dbSaveTcHireInvoice(savePayload({ status: 1, selApprovers: [] }), { userId: '1', pool: fakePool(ctxRules) }),
      /Please select Level 1 Approvers first/,
    );
  });

  it('writes the Level 1 alert on send for approval', async () => {
    const pool = fakePool(ctxRules);
    await dbSaveTcHireInvoice(savePayload({ status: 1 }), { userId: '1', pool });
    const alert = pool.log.find((e) => /^INSERT INTO alert_master/.test(e.sql));
    assert.ok(alert, 'alert written');
    assert.ok(alert.params.includes('HIRE INVOICE'));
    assert.ok(alert.params.some((p) => /for Level 1 Approval/.test(String(p))));
  });
});

describe('receipts, delete and cancel', () => {
  const approved = {
    INVOICEID: 1500, COMID: 318, RANDOMID: 93761, STATUS: 5, INVOICE_TYPE: 'Interim', INVOICE_NO: 'S260027H16', NET_PAYABLE_TAX: '1000',
  };
  const rules = [
    [/^INSERT INTO invoice_tchire_master/, () => [{ insertId: 1600 }]],
    [/FROM invoice_tchire_master WHERE INVOICEID/, () => [[approved]]],
    [/FROM invoice_tchire_slave4 WHERE INVOICEID/, () => [[{ INVOICE_SLAVE4ID: 9, OFF_REASON: 'R' }]]],
    [/^INSERT INTO invoice_tchire_slave4/, () => [{ insertId: 10 }]],
  ];

  it('stores several partial receipts in invoice_tchire_slave8 and their total in P_AMT', async () => {
    const pool = fakePool(rules);
    const result = await dbReceiveTcHireInvoicePayment(1500, {
      remarks: 'part payments',
      rows: [
        { date: '04-12-2026', remarks: 'first', amount: '400' },
        { date: '05-12-2026', remarks: 'second', amount: '600.5' },
        { date: '', remarks: 'blank', amount: '' },
      ],
    }, { userId: '9', pool });
    assert.equal(result.pAmt, 1000.5);
    const update = pool.log.find((e) => /^UPDATE invoice_tchire_master SET P_REMARKS/.test(e.sql));
    assert.equal(update.params[1], 1000.5);
    assert.match(update.sql, /NEW_PAY_FLAG = 1/);
    const rows = pool.log.filter((e) => /^INSERT INTO invoice_tchire_slave8/.test(e.sql));
    assert.deepEqual(rows.map((r) => r.params.slice(1)), [['2026-12-04', 'first', 400], ['2026-12-05', 'second', 600.5]]);
    assert.ok(pool.log.findIndex((e) => /^DELETE FROM invoice_tchire_slave8/.test(e.sql))
      < pool.log.findIndex((e) => /^INSERT INTO invoice_tchire_slave8/.test(e.sql)));
  });

  it('refuses a half-filled receipt instead of dropping it, and stores each receipt to the cent', async () => {
    await assert.rejects(
      dbReceiveTcHireInvoicePayment(1500, {
        rows: [{ date: '04-12-2026', amount: '100' }, { date: '', amount: '50' }],
      }, { userId: '9', pool: fakePool(rules) }),
      (e) => e.status === 400 && /row 2/.test(e.message),
    );
    const pool = fakePool(rules);
    const result = await dbReceiveTcHireInvoicePayment(1500, {
      rows: [{ date: '04-12-2026', amount: '10.005' }, { date: '05-12-2026', amount: '10.005' }],
    }, { userId: '9', pool });
    const rows = pool.log.filter((e) => /^INSERT INTO invoice_tchire_slave8/.test(e.sql));
    assert.equal(rows.reduce((s, r) => s + r.params[3], 0), result.pAmt);
  });

  it('delete removes every child table, the receipts and the alert rows', async () => {
    const pool = fakePool(rules);
    await dbDeleteTcHireInvoice(1500, { userId: '9', pool });
    const sql = pool.sql();
    for (const table of ['slave1', 'slave2', 'slave3', 'slave4', 'slave41', 'slave5', 'slave8', 'adj', 'hire_salve']) {
      assert.match(sql, new RegExp(`DELETE FROM invoice_tchire_${table} WHERE`), table);
    }
    assert.match(sql, /DELETE FROM invoice_tchire_master WHERE INVOICEID/);
    const alert = pool.log.find((e) => /^DELETE FROM alert_master/.test(e.sql));
    assert.deepEqual(alert.params, [1500, 'HIRE INVOICE']);
  });

  it('cancel inserts a Credit copy with STATUS 8, copies the children and marks the original STATUS 8', async () => {
    const pool = fakePool(rules);
    const result = await dbCancelTcHireInvoice(1500, { userId: '9', pool });
    assert.equal(result.creditInvoiceId, '1600');
    const copy = pool.log.find((e) => /^INSERT INTO invoice_tchire_master/.test(e.sql));
    assert.match(copy.sql, /'Credit', 8 FROM invoice_tchire_master/);
    const sql = pool.sql();
    for (const table of ['slave1', 'slave2', 'slave3', 'slave5', 'adj', 'slave8', 'hire_salve', 'slave4', 'slave41']) {
      assert.match(sql, new RegExp(`INSERT INTO invoice_tchire_${table} `), table);
    }
    assert.ok(pool.log.some((e) => /^UPDATE invoice_tchire_master SET STATUS = 8 WHERE INVOICEID/.test(e.sql)));
  });

  it('refuses to cancel or receive on a row that is not approved', async () => {
    const draft = fakePool([[/FROM invoice_tchire_master WHERE INVOICEID/, () => [[{ ...approved, STATUS: 8 }]]]]);
    await assert.rejects(dbCancelTcHireInvoice(1500, { pool: draft }), (e) => e.status === 409);
    await assert.rejects(dbReceiveTcHireInvoicePayment(1500, { rows: [{ date: '04-12-2026', amount: '1' }] }, { pool: draft }), (e) => e.status === 409);
  });
});
