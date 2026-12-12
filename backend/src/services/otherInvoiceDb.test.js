import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  cancelOtherInvoiceOn,
  computePayable,
  receiveOtherInvoicePaymentOn,
  saveOtherInvoiceOn,
} from './otherInvoiceDb.js';
import { getOtherInvoiceStore } from './otherInvoiceStores.js';

/** Records every statement; answers by the first matching rule, otherwise an empty result. */
function fakePool(rules = []) {
  const log = [];
  const conn = {
    async beginTransaction() { log.push({ sql: 'BEGIN', params: [] }); },
    async commit() { log.push({ sql: 'COMMIT', params: [] }); },
    async rollback() { log.push({ sql: 'ROLLBACK', params: [] }); },
    release() {},
    async query(sql, params = []) {
      log.push({ sql, params });
      const rule = rules.find(([pattern]) => pattern.test(sql));
      return rule ? rule[1](params) : [[]];
    },
  };
  return { log, sql: () => log.map((e) => e.sql).join('\n'), query: conn.query, getConnection: async () => conn };
}

const TC_PAYLOAD = {
  comId: '318',
  vendorId: 'CN0018',
  randomId: '93761',
  pType: 'Other Expense Invoice',
  shortDesc: 'BAINBRIDGE (OWNERS) (Legal)',
  grossAmt: '1170.98',
  shipOwner: 'OB0001',
  invType: 'Final',
  atten: 'Accounts',
  invoiceNo: 'S260027LEGAL',
  invoiceDate: '03-12-2026',
  exchangeRate: '1',
  exchangeDate: '03-12-2026',
  exchangeCurrency: 'USD',
  paymentTerms: '14 days',
  nob: '1',
  status: 0,
  // posted totals must be ignored for TC
  netPayable: '1',
  netPayableTax: '1',
  addRows: [{ description: 'Courier', amount: '10', costType: 'DE0053' }],
  subRows: [{ description: 'Discount', amount: '5.50', costType: 'IE0002' }],
  adjAddRows: [
    { costType: 'DE0002', fixtureNo: 'S260027', vessel: '1813', description: 'Adj', amount: '100' },
    { costType: '', fixtureNo: '', vessel: '', description: '', amount: '' },
  ],
  adjSubRows: [{ amount: '' }],
};

const insertOf = (db, table) => db.log.find((e) => new RegExp(`^INSERT INTO ${table}\\s`).test(e.sql.trim()));

describe('computePayable', () => {
  it('adds, subtracts and applies GST on the net', () => {
    const r = computePayable({
      grossAmt: 1000, clubTotal: 0, addTotal: 110, subTotal: 10, taxApplicable: 1, gstVat: 1,
      sgstPercent: 5, cgstPercent: 5, igstPercent: 0, vatPercent: 0,
    });
    assert.equal(r.netPayable, 1100);
    assert.equal(r.netPayableTax, 1210);
  });

  it('TC legacy tax: IGST zeroes SGST/CGST (otc:346-368)', () => {
    const r = computePayable({
      grossAmt: 1000, clubTotal: 0, addTotal: 0, subTotal: 0, taxApplicable: 1, gstVat: 1,
      sgstPercent: 9, cgstPercent: 0, igstPercent: 18, vatPercent: 0, legacyTax: true,
    });
    assert.equal(r.sgstPercent, 0);
    assert.equal(r.sgstAmount, 0);
    assert.equal(r.igstAmount, 180);
    assert.equal(r.netPayableTax, 1180);
  });

  it('TC legacy tax: tax on the unrounded final amount (otc:608-631)', () => {
    const tc = computePayable({
      grossAmt: 100.245, clubTotal: 0, addTotal: 0, subTotal: 0, taxApplicable: 1, gstVat: 1,
      sgstPercent: 9, cgstPercent: 9, igstPercent: 0, vatPercent: 0, legacyTax: true,
    });
    // Legacy: 100.245 + 9.02205 + 9.02205 = 118.2891 -> 118.29
    assert.equal(tc.netPayableTax, 118.29);
    assert.equal(tc.sgstAmount, 9.02);
  });

  it('Spot keeps adding all GST rates on the rounded net', () => {
    const r = computePayable({
      grossAmt: 1000, clubTotal: 0, addTotal: 0, subTotal: 0, taxApplicable: 1, gstVat: 1,
      sgstPercent: 9, cgstPercent: 0, igstPercent: 18, vatPercent: 0,
    });
    assert.equal(r.netPayableTax, 1270);
  });
});

describe('TC other invoice save', () => {
  it('writes only TC tables, recomputes totals and skips blank adjustment rows', async () => {
    const pool = fakePool([[/^INSERT INTO invoice_tcother_master/, () => [{ insertId: 9 }]]]);
    const result = await saveOtherInvoiceOn(pool, getOtherInvoiceStore('tc'), TC_PAYLOAD, { userId: 1 });

    assert.equal(result.invoiceId, 9);
    assert.equal(result.netPayable, 1275.48); // 1170.98 + 10 + 100 - 5.50, not the posted 1
    assert.doesNotMatch(pool.sql(), /other_invoice_(master|slave)/);
    const master = insertOf(pool, 'invoice_tcother_master');
    assert.match(master.sql, /INV_IDENTITY/);
    assert.match(master.sql, /SHORT_DESC/);
    assert.match(master.sql, /RANDOMID/);
    assert.match(master.sql, /FINAL_AMOUNT/);
    assert.match(master.sql, /INVOICE_NO/);
    const adjInserts = pool.log.filter((e) => /^INSERT INTO invoice_tcother_adj/.test(e.sql.trim()));
    assert.equal(adjInserts.length, 1);
    const lineInserts = pool.log.filter((e) => /^INSERT INTO invoice_tcother_slave1/.test(e.sql.trim()));
    assert.equal(lineInserts.length, 2);
    assert.ok(lineInserts[0].params.includes('DE0053'));
  });

  it('saves IGST over SGST/CGST and the Legacy payable (otc:346-368, 599-640)', async () => {
    const pool = fakePool([[/^INSERT INTO invoice_tcother_master/, () => [{ insertId: 9 }]]]);
    const result = await saveOtherInvoiceOn(pool, getOtherInvoiceStore('tc'), {
      ...TC_PAYLOAD, taxApplicable: 1, gstVat: 1, sgstPercent: '9', cgstPercent: '9', igstPercent: '18',
    }, { userId: 1 });
    // 1275.48 + 18% IGST = 1505.0664 -> 1505.07; SGST/CGST are zeroed, not added
    assert.equal(result.netPayableTax, 1505.07);
    const master = insertOf(pool, 'invoice_tcother_master');
    const cols = master.sql.match(/\(([^)]*)\)\s*VALUES/)[1].split(',').map((c) => c.trim());
    const at = (col) => master.params[cols.indexOf(col)];
    assert.equal(Number(at('SGST_PERCENT')), 0);
    assert.equal(Number(at('CGST_PERCENT')), 0);
    assert.equal(Number(at('IGST_PERCENT')), 18);
  });

  it('keys the draft by trip, vendor, identity and description', async () => {
    const pool = fakePool([[/^INSERT INTO invoice_tcother_master/, () => [{ insertId: 9 }]]]);
    await saveOtherInvoiceOn(pool, getOtherInvoiceStore('tc'), TC_PAYLOAD, { userId: 1 });
    const lookup = pool.log.find((e) => /SELECT \* FROM invoice_tcother_master/.test(e.sql));
    assert.match(lookup.sql, /RANDOMID = \?[\s\S]*VENDOR = \?[\s\S]*INV_IDENTITY = \?[\s\S]*SHORT_DESC = \?[\s\S]*STATUS < 5/);
    assert.ok(lookup.params.includes('Other Expense Invoice'));
  });

  it('rejects a missing Legacy-required field and an approved invoice', async () => {
    await assert.rejects(
      saveOtherInvoiceOn(fakePool(), getOtherInvoiceStore('tc'), { ...TC_PAYLOAD, paymentTerms: '' }),
      /Payment Terms is required/,
    );
    const pool = fakePool([[/SELECT \* FROM invoice_tcother_master WHERE INVOICEID/, () => [[{ INVOICEID: 5, STATUS: 5 }]]]]);
    await assert.rejects(
      saveOtherInvoiceOn(pool, getOtherInvoiceStore('tc'), { ...TC_PAYLOAD, invoiceId: '5' }),
      /already approved/,
    );
  });

  it('sets SYNC_STATUS when approved', async () => {
    const pool = fakePool([[/^INSERT INTO invoice_tcother_master/, () => [{ insertId: 9 }]]]);
    await saveOtherInvoiceOn(pool, getOtherInvoiceStore('tc'), { ...TC_PAYLOAD, status: 5 }, { userId: 1 });
    assert.match(insertOf(pool, 'invoice_tcother_master').sql, /SYNC_STATUS/);
  });
});

describe('Spot other invoice save is unchanged in shape', () => {
  it('writes the Spot master and slave tables with the posted totals', async () => {
    const pool = fakePool([[/^INSERT INTO other_invoice_master/, () => [{ insertId: 4 }]]]);
    const result = await saveOtherInvoiceOn(pool, getOtherInvoiceStore('spot'), {
      id: '3,21,CH0008,100,Other Income', comId: '3', fcaId: '21', vendorId: 'CH0008', pType: 'Other Income',
      shipOwner: 'OB0001', invoiceNo: 'X1', invoiceDate: '03-12-2026', grossAmt: '100', netPayable: '90', netPayableTax: '90',
      addRows: [{ description: 'a', amount: '5' }],
    }, { userId: 1 });
    assert.equal(result.netPayable, 90);
    assert.match(insertOf(pool, 'other_invoice_master').sql, /MESSAGE[\s\S]*P_TYPE[\s\S]*MANUAL_VENDOR_NAME/);
    assert.match(insertOf(pool, 'other_invoice_slave').sql, /INVOICEID, DESCRIPTION, AMOUNT, IDENTIFY\)/);
    assert.doesNotMatch(pool.sql(), /invoice_tcother/);
  });
});

describe('receipts and cancel follow the store', () => {
  it('TC receipt is repeatable, needs remarks and writes no PAYMENT_STATUS', async () => {
    const pool = fakePool([[/^UPDATE invoice_tcother_master/, () => [{ affectedRows: 1 }]]]);
    const store = getOtherInvoiceStore('tc');
    await receiveOtherInvoicePaymentOn(pool, store, 1, { amount: '500', paymentDate: '04-12-2026', remarks: 'r1' }, 1);
    await receiveOtherInvoicePaymentOn(pool, store, 1, { amount: '1275.48', paymentDate: '05-12-2026', remarks: 'r2' }, 1);
    assert.equal(pool.log.filter((e) => /^UPDATE invoice_tcother_master/.test(e.sql)).length, 2);
    assert.doesNotMatch(pool.sql(), /PAYMENT_STATUS/);
    await assert.rejects(
      receiveOtherInvoicePaymentOn(pool, store, 1, { amount: '1', paymentDate: '05-12-2026' }, 1),
      /remarks are required/,
    );
  });

  it('TC cancel writes a STATUS 8 Credit copy with ORC_ID and adjustment rows', async () => {
    const row = { INVOICEID: 1, STATUS: 5, COMID: 318, INVOICE_NO: 'N' };
    const pool = fakePool([
      [/^SELECT \* FROM invoice_tcother_master/, () => [[row]]],
      [/^INSERT INTO invoice_tcother_master/, () => [{ insertId: 2 }]],
      [/^SELECT DESCRIPTION, AMOUNT, IDENTIFY, ORC_ID FROM invoice_tcother_slave1/, () => [[{ DESCRIPTION: 'd', AMOUNT: 1, IDENTIFY: 'ADD', ORC_ID: 'DE1' }]]],
      [/FROM invoice_tcother_adj/, () => [[{ DESCRIPTION: 'a', AMOUNT: 2, IDENTIFY: 'ADD', ORC_ID: 'DE2', FIXTURE_NO: 'F', VESSEL: '1' }]]],
    ]);
    const result = await cancelOtherInvoiceOn(pool, getOtherInvoiceStore('tc'), 1, 1);
    assert.equal(result.creditInvoiceId, 2);
    const copy = insertOf(pool, 'invoice_tcother_master');
    assert.ok(copy.params.includes('Credit') && copy.params.includes(8));
    assert.ok(pool.log.some((e) => /^INSERT INTO invoice_tcother_adj/.test(e.sql.trim())));
    assert.ok(pool.log.some((e) => /ORC_ID\)/.test(e.sql) && /INSERT INTO invoice_tcother_slave1/.test(e.sql)));
    assert.ok(pool.log.some((e) => /UPDATE invoice_tcother_master SET STATUS = 8/.test(e.sql)));
  });

  it('TC cancel refuses an invoice that is not approved', async () => {
    const pool = fakePool([[/^SELECT \* FROM invoice_tcother_master/, () => [[{ INVOICEID: 1, STATUS: 1 }]]]]);
    await assert.rejects(cancelOtherInvoiceOn(pool, getOtherInvoiceStore('tc'), 1, 1), /Only approved/);
  });
});

describe('store registry', () => {
  it('throws 400 for an unknown profile', () => {
    assert.throws(() => getOtherInvoiceStore('x'), (e) => e.status === 400);
  });
});
