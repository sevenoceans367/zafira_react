import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  allowedStatuses,
  buildTcHireSave,
  computeTcHireTotals,
  deleteTcHireStatementOn,
  nextTcInvoiceNo,
  writeTcHireStatement,
} from './hireStatementTcDb.js';

/** Records every statement; answers by the first matching rule, otherwise an empty result. */
function fakeDb(rules = []) {
  const log = [];
  let nextId = 1000;
  return {
    log,
    sql: () => log.map((entry) => entry.sql).join('\n'),
    async query(sql, params = []) {
      log.push({ sql, params });
      const rule = rules.find(([pattern]) => pattern.test(sql));
      if (rule) return rule[1](params);
      if (/^\s*INSERT/i.test(sql)) return [{ insertId: nextId++ }];
      return [[]];
    },
  };
}

const insertsInto = (db, table) => db.log.filter((entry) => new RegExp(String.raw`^\s*INSERT INTO ${table}\s+\(`).test(entry.sql));
const columnsOf = (entry) => entry.sql.match(/\(([^)]*)\)/)[1].split(',').map((name) => name.trim());
const valueOf = (entry, name) => entry.params[columnsOf(entry).indexOf(name)];
/** alert_master inserts keep ADDONDATE/SHOW_STATUS literal: params are ADDEDBY, SENDTO, REDIRECTTO, IDENTIFY, COMMENTS, IDENTIFYID, MCOMPANYID. */
const alertOf = (entry) => ({
  sendTo: entry.params[1],
  redirectTo: entry.params[2],
  identify: entry.params[3],
  comments: entry.params[4],
  identifyId: entry.params[5],
});

/** FUGA statement S260027H13 (INVOICEID 1015) as stored in the clone. */
const FUGA_1015 = {
  periods: [{
    randomId: '64369', rate: 12750, hireFrom: '07-11-2025 09:00', hireTo: '21-05-2026 09:00',
    ballast: 0, addCommPer: 3.75, broCommPer: 0, cveMonth: 1500,
  }],
  chkOffhire: true,
  chkDelivery: true,
  offhireRows: [{ offFrom: '10-02-2026 07:30', offTo: '10-02-2026 10:24', percent: 100, days: 0.12083, hireRate: 12750, bunkers: [] }],
  addRows: [{ amount: 500 }, { amount: 1000 }, { amount: 1000 }, { amount: 169 }, { amount: 2600 }],
  subRows: [{ amount: 828.61 }],
  surveyRows: [{ amount: 0, chkOwnerAcc: false }, { amount: 0, chkOwnerAcc: false }],
  bunkerDelRows: [
    { bunkerId: '29', qty: 653.27, price: 500 },
    { bunkerId: '23', qty: 85.425, price: 680 },
  ],
};

describe('computeTcHireTotals', () => {
  it('reproduces the stored FINAL_AMT of FUGA INVOICEID 1015 to the cent', () => {
    const calc = computeTcHireTotals(FUGA_1015);
    assert.equal(calc.periodRows[0].utilisedDays, 194.87917, 'off-hire days are cut out of the period');
    assert.equal(calc.totalHire, 2484709.42);
    assert.equal(calc.addCommTotal, 93176.6);
    assert.equal(calc.cveTotal, 9610.48);
    assert.equal(calc.finalAmt, 2790307.69);
  });

  it('subtracts earlier payments and ORC recoveries from the balance, not from the final amount', () => {
    const calc = computeTcHireTotals({
      ...FUGA_1015,
      prevStatements: [{ pAmt: 1000 }, { pAmt: 250.5 }],
      recoveries: [{ amount: 100 }],
    });
    assert.equal(calc.finalAmt, 2790307.69);
    assert.equal(calc.balance, 2790307.69 - 1350.5);
  });

  it('uses each period rate and adds the ballast bonus to the commission base only when ticked', () => {
    const input = {
      periods: [
        { randomId: '1', rate: 10000, hireFrom: '01-01-2026 00:00', hireTo: '11-01-2026 00:00', ballast: 5000, addCommPer: 2, broCommPer: 1, cveMonth: 0 },
        { randomId: '2', rate: 20000, hireFrom: '11-01-2026 00:00', hireTo: '16-01-2026 00:00', ballast: 0, addCommPer: 2, broCommPer: 1, cveMonth: 0 },
      ],
    };
    const without = computeTcHireTotals(input);
    assert.equal(without.totalHire, 200000);
    assert.equal(without.addCommTotal, 4000);
    const withBallast = computeTcHireTotals({ ...input, chkBallast: true });
    assert.equal(withBallast.totalHire, 205000);
    assert.equal(withBallast.addCommTotal, 4100);
    assert.equal(withBallast.broCommTotal, 2050);
  });

  it('subtracts every off-hire bunker row, with or without a grade (invoice_hiretc.php:643-658)', () => {
    const calc = computeTcHireTotals({
      ...FUGA_1015,
      offhireRows: [{
        ...FUGA_1015.offhireRows[0],
        bunkers: [{ bunkerId: '29', qty: 10, price: 500 }, { bunkerId: '', qty: 99, price: 99 }],
      }],
    });
    // 10 x 500 + 99 x 99 (no grade) = 5,000 + 9,801 = 14,801
    assert.equal(calc.ownersBunker, 14801);
    assert.equal(calc.finalAmt, Number((2790307.69 - 14801).toFixed(2)));
  });

  it('keeps the Legacy PA0001 accumulator reset: a later non-PA0001 row clears it', () => {
    const base = { periods: [], adjSubRows: [] };
    const first = computeTcHireTotals({ ...base, adjAddRows: [{ orcId: 'PA0001', amount: 100 }, { orcId: 'DE0038', amount: 50 }] });
    assert.equal(first.finalAmt, 150, 'PA0001 amount stays in the statement because the next row reset the accumulator');
    const last = computeTcHireTotals({ ...base, adjAddRows: [{ orcId: 'DE0038', amount: 50 }, { orcId: 'PA0001', amount: 100 }] });
    assert.equal(last.finalAmt, 50, 'trailing PA0001 is taken out of the final amount');
    assert.equal(last.previousAdjustment, 100);
    assert.equal(last.payableAfterPrevAdj, 150);
  });
});

describe('allowedStatuses (TC:3213-3252)', () => {
  const user = (flags) => ({ creator: false, approver1: false, approver2: false, hasApp1: true, hasApp2: true, sendForApprovalStatus: 1, ...flags });

  it('lets the creator save or send a new, status 0 or status 2 statement', () => {
    assert.deepEqual([...allowedStatuses(user({ creator: true }), null)].sort(), [0, 1]);
    assert.deepEqual([...allowedStatuses(user({ creator: true }), 2)].sort(), [0, 1]);
    assert.equal(allowedStatuses(user({ creator: true }), 1).size, 0);
  });

  it('skips levels with no approvers and sends level 2 approvals to status 3 only when level 2 exists', () => {
    assert.deepEqual([...allowedStatuses(user({ creator: true, sendForApprovalStatus: 5 }), null)].sort(), [0, 5]);
    assert.deepEqual([...allowedStatuses(user({ approver1: true }), 1)].sort(), [2, 3]);
    assert.deepEqual([...allowedStatuses(user({ approver1: true, hasApp2: false }), 4)].sort(), [2, 5]);
    assert.deepEqual([...allowedStatuses(user({ approver2: true }), 3)].sort(), [4, 5]);
    assert.deepEqual([...allowedStatuses(user({ approver2: true, hasApp1: false }), 3)].sort(), [2, 5]);
    assert.equal(allowedStatuses(user({ approver2: true }), 5).size, 0);
  });
});

const ESTIMATE = {
  tcoutId: 564,
  tcNo: 'S260027',
  periodId: '58',
  vesselName: 'FUGA',
  randomId: '93761',
  vendor: { BANKING_DETAILS: 'Bank text' },
  periods: [{
    randomId: '64369', deliveryDate: '07-11-2025 09:00', rate: 12750, totalDays: 348.62569, ballast: 0,
    addCommPer: 3.75, broCommPer: 0, cveMonth: 1500,
  }],
  recoveries: [
    { key: '7386', expenseTypeId: '2', description: 'DE0074', amount: 100, vendorId: 'SO1272' },
    { key: '7387', expenseTypeId: '2', description: 'DE0074', amount: 100, vendorId: 'SO1272' },
  ],
};

const PAYLOAD = {
  status: 1,
  invoiceType: 'Interim',
  invoiceNo: 'S260027 H24',
  invoiceDate: '03-12-2026',
  exchangeRate: '1',
  exchangeDate: '02-09-2026',
  exchangeCurrency: 'USD',
  paymentTerms: 'IMMEDIATE',
  shipOwner: 'OB0001',
  bankingId: '29984',
  selApprovers: ['75'],
  chkOffhire: 1,
  chkDelivery: 1,
  finalAmt: 1,
  balanceToOwner: 1,
  periods: [{ randomId: '64369', hireFrom: '07-11-2025 09:00', hireTo: '21-05-2026 09:00', dailyRate: 1 }],
  offhireRows: JSON.stringify([{ reason: 'DECK', offFrom: '10-02-2026 07:30', offTo: '10-02-2026 10:24', percent: 100, days: 0.12083, hireRate: 12750 }, { reason: '', percent: 0 }]),
  addRows: [{ orcId: 'DE0038', description: 'DAMAGE', amount: 500 }, { description: '', amount: 0 }],
  subRows: [],
  adjAddRows: [{ description: '', amount: 0 }],
  holdRows: [{ description: 'IHC', amount: 12500 }],
  surveyRows: [{ description: 'Joint On-Hire Survey', amount: 0 }],
  bunkerDelRows: [{ bunkerId: '29', qty: 653.27, price: 500 }, { bunkerId: '', qty: 0, price: 0 }],
  recoveryKeys: ['7386'],
  prevStatementKeys: ['TC:916'],
};
const PREV = new Map([['TC:916', { pAmt: 1000 }]]);
const build = (overrides = {}) => buildTcHireSave({ ...PAYLOAD, ...overrides }, { estimate: ESTIMATE, prevLookup: PREV });

describe('buildTcHireSave', () => {
  it('recomputes every total from the estimate and ignores client totals and rates', () => {
    const built = build();
    assert.equal(built.master.HIRE_AMT, 2484709.42);
    assert.equal(built.periods[0].hireAmt, 2484709.42);
    assert.equal(built.periods[0].utilisedDays, 194.87917);
    assert.equal(built.master.FINAL_AMT, built.calc.finalAmt);
    assert.notEqual(built.master.FINAL_AMT, 1);
    assert.equal(built.master.BALANCE_TO_OWNER, Number((built.calc.finalAmt - 1000 - 100).toFixed(2)));
    assert.equal(built.master.INVOICE_NO, 'S260027H24', 'spaces are stripped from the number');
    assert.equal(built.master.BANKING_DETAILS, 'Bank text');
    assert.equal(built.master.IS_SHOW_TC, 1);
  });

  it('does not persist blank lines, adjustments, off-hire rows or gradeless bunker rows', () => {
    const built = build();
    assert.equal(built.addRows.length, 1);
    assert.equal(built.adjAddRows.length, 0);
    assert.equal(built.offhireRows.length, 1);
    assert.equal(built.bunkerDelRows.length, 1);
    assert.deepEqual(built.recoveries.map((r) => r.key), ['7386']);
    assert.deepEqual(built.prevStatements, [{ identify: 'TC', id: '916', pAmt: 1000 }]);
  });

  it('rejects the Legacy client-side rules on the server too', () => {
    assert.throws(() => build({ selApprovers: [] }), /Level 1 Approvers/);
    assert.throws(() => build({ periods: [{ randomId: '64369', hireTo: '' }] }), /Hire To/);
    assert.throws(() => build({ adjAddRows: [{ orcId: 'DE0038', description: 'x', amount: 5 }] }), /all the fields in Adjustment/);
    assert.throws(() => build({ addRows: [{ description: 'x', amount: 5 }] }), /Cost Type/);
    assert.throws(() => build({ paymentTerms: '' }), /Payment Terms/);
    assert.throws(() => build({ prevStatementKeys: ['TC:999'] }), /not an approved statement/);
  });
});

describe('writeTcHireStatement', () => {
  const ctx = {
    userId: 75, comId: '318', randomId: 93761, existing: null, vesselName: 'FUGA', userName: 'Tester', creatorId: undefined,
    redirectTo: () => './invoice_hiretc.php?comid=318&page=1&randomid=93761',
    recentWork: () => 'Interim Hire Statement (S260027H24) Created Successfully.',
  };

  it('inserts the master as Legacy stores it, then the child rows in Legacy order', async () => {
    const db = fakeDb();
    await writeTcHireStatement(db, build(), ctx);

    const master = insertsInto(db, 'invoice_hiretc_master')[0];
    assert.equal(valueOf(master, 'RANDOMID'), 93761);
    assert.equal(valueOf(master, 'COMID'), '318');
    assert.equal(valueOf(master, 'TCOUTID'), 564);
    assert.equal(valueOf(master, 'STATUS'), 1);
    assert.equal(valueOf(master, 'CREATOR'), 75);
    assert.equal(valueOf(master, 'APPROVERS'), '75');
    assert.equal(valueOf(master, 'STATEMENT_DATE'), '1970-01-01');
    assert.equal(valueOf(master, 'IS_SHOW_TC'), 1);
    assert.equal(valueOf(master, 'PAYMENT_STATUS'), 'payment_payable');
    assert.equal(valueOf(master, 'VENDOR_SLAVEID'), 29984);
    assert.ok(!columnsOf(master).includes('HIRE_FROM'), 'insert leaves HIRE_FROM/HIRE_TO untouched like Legacy');
    assert.ok(!columnsOf(master).includes('P_AMT'));

    const order = db.log
      .map((entry) => entry.sql.match(/^\s*INSERT INTO (\w+)/)?.[1])
      .filter(Boolean)
      .filter((table, i, all) => all.indexOf(table) === i);
    assert.deepEqual(order, [
      'invoice_hiretc_master', 'invoice_hiretc_slave1', 'invoice_hiretc_slave3', 'invoice_hiretc_slave5',
      'invoice_hiretc_slave2', 'invoice_hiretc_slave6', 'invoice_hiretc_slave7', 'recent_work_master', 'alert_master',
    ]);

    const slave3 = insertsInto(db, 'invoice_hiretc_slave3')[0];
    assert.equal(valueOf(slave3, 'RANDOMID'), '64369');
    assert.equal(valueOf(slave3, 'HIRE_FROM'), '2025-11-07 09:00:00');
    assert.equal(valueOf(slave3, 'HIRE_TO'), '2026-05-21 09:00:00');
    assert.equal(valueOf(insertsInto(db, 'invoice_hiretc_slave6')[0], 'IDENTITY'), 2);
    assert.equal(valueOf(insertsInto(db, 'invoice_hiretc_slave7')[0], 'IDENTIFY'), 'TC');
    assert.equal(valueOf(insertsInto(db, 'invoice_hiretc_slave2')[0], 'IDENTIFY'), 'DEL');
    assert.equal(insertsInto(db, 'invoice_hiretc_adj').length, 0, 'blank adjustment rows are not written');
  });

  it('writes the TC HIRE STATEMENT alert to the posted level 1 approvers', async () => {
    const db = fakeDb();
    await writeTcHireStatement(db, build(), ctx);
    const clear = db.log.find((entry) => /UPDATE alert_master SET SHOW_STATUS = 0/.test(entry.sql));
    assert.deepEqual(clear.params, ['TC HIRE STATEMENT', 1000]);
    const alert = insertsInto(db, 'alert_master')[0];
    const sent = alertOf(alert);
    assert.equal(sent.identify, 'TC HIRE STATEMENT');
    assert.equal(sent.sendTo, '75');
    assert.equal(sent.identifyId, 1000);
    assert.match(sent.comments, /Tester sent TC HIRE STATEMENT \(FUGA - S260027H24\) for Level 1 Approval/);
    assert.match(sent.redirectTo, /invoice_hiretc\.php\?comid=318&page=1&randomid=93761/);
  });

  it('approving marks the row for sync and alerts the accounts users', async () => {
    const db = fakeDb([[/FROM approval_matrix am/, () => [[{ id: 83 }]]]]);
    await writeTcHireStatement(db, build({ status: 5 }), ctx);
    assert.ok(db.log.some((entry) => /UPDATE invoice_hiretc_master SET SYNC_STATUS = 1/.test(entry.sql)));
    const alert = insertsInto(db, 'alert_master')[0];
    assert.equal(alertOf(alert).sendTo, '83');
    assert.match(alertOf(alert).comments, /Approved TC HIRE STATEMENT/);
  });

  it('updates an existing draft in place after clearing every child table', async () => {
    const db = fakeDb();
    const existing = { INVOICEID: 1500, CREATOR: 140, APPROVERS: '151', PAYMENT_STATUS: 'payment_payable' };
    const built = buildTcHireSave({ ...PAYLOAD, status: 3 }, { estimate: ESTIMATE, prevLookup: PREV, existing });
    await writeTcHireStatement(db, built, { ...ctx, existing, creatorId: 140 });

    assert.equal(insertsInto(db, 'invoice_hiretc_master').length, 0);
    const update = db.log.find((entry) => /^\s*UPDATE invoice_hiretc_master SET INVOICE_DATE/.test(entry.sql));
    assert.match(update.sql, /HIRE_FROM = \?, HIRE_TO = \?/);
    assert.ok(update.params.includes('151'), 'approvers are kept after level 1');
    assert.ok(!update.params.includes('75'));
    assert.equal(update.params.at(-1), 1500);
    for (const table of ['slave1', 'slave2', 'slave3', 'slave4', 'slave5', 'slave51', 'slave6', 'slave7', 'adj']) {
      assert.ok(db.log.some((entry) => entry.sql === `DELETE FROM invoice_hiretc_${table} WHERE INVOICEID = ?` && entry.params[0] === 1500), table);
    }
  });
});

describe('deleteTcHireStatementOn', () => {
  it('removes the master, every child table and the alert rows (Legacy leaves orphans)', async () => {
    const db = fakeDb([[/FROM invoice_hiretc_master/, () => [[{ INVOICEID: 980, INVOICE_NO: 'S260027H9', INVOICE_TYPE: 'Interim' }]]]]);
    await deleteTcHireStatementOn(db, '980', { userId: 75, recentWork: (row) => `${row.INVOICE_TYPE} TC Hire Statement (${row.INVOICE_NO}) deleted Successfully.` });
    const sql = db.sql();
    for (const table of ['master', 'slave1', 'slave2', 'slave3', 'slave4', 'slave5', 'slave51', 'slave6', 'slave7', 'adj']) {
      assert.match(sql, new RegExp(`DELETE FROM invoice_hiretc_${table} WHERE INVOICEID = \\?`), table);
    }
    assert.match(sql, /DELETE FROM alert_master WHERE IDENTIFY = \? AND IDENTIFYID = \?/);
    const work = insertsInto(db, 'recent_work_master')[0];
    assert.equal(valueOf(work, 'WORK'), 'Interim TC Hire Statement (S260027H9) deleted Successfully.');
  });

  it('rejects an unknown statement', async () => {
    await assert.rejects(deleteTcHireStatementOn(fakeDb(), '1', { userId: 1, recentWork: () => '' }), /not found/);
  });
});

describe('nextTcInvoiceNo (FN:47248)', () => {
  it('adds one to the latest non-PFHS number of the contract', async () => {
    const pool = fakeDb([
      [/SELECT PERIODID FROM chartering_estimate_tc_master/, () => [[{ PERIODID: 58 }]]],
      [/FROM invoice_hiretc_master/, () => [[{ INVOICE_NO: 'S260027H23', INVOICE_DATE: '2026-10-01' }]]],
    ]);
    assert.equal(await nextTcInvoiceNo(pool, { tcNo: 'S260027', comId: 318 }), 'S260027H24');
  });

  it('continues from the previous COMID of the period for the first statement of a contract', async () => {
    const pool = fakeDb([
      [/SELECT PERIODID FROM chartering_estimate_tc_master/, () => [[{ PERIODID: 58 }]]],
      [/COMID < \?/, () => [[{ COMID: 317 }]]],
      [/FROM invoice_hiretc_master\s+WHERE COMID = \?/, ([id]) => [id === 317 ? [{ INVOICE_NO: 'S260024H8', INVOICE_DATE: '2026-02-01' }] : []]],
    ]);
    assert.equal(await nextTcInvoiceNo(pool, { tcNo: 'S260027', comId: 318 }), 'S260027H9');
  });

  it('starts at H1 without any earlier statement or period', async () => {
    const pool = fakeDb([[/SELECT PERIODID FROM chartering_estimate_tc_master/, () => [[{ PERIODID: 0 }]]]]);
    assert.equal(await nextTcInvoiceNo(pool, { tcNo: 'S260099', comId: 400 }), 'S260099H1');
  });
});
