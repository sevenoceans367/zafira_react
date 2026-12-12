/**
 * Where each Ops family keeps its Other Invoices. The SQL in otherInvoiceDb.js takes every
 * table, column, approval flag and policy from the store, so Spot and TC share one code path;
 * the only place the two resolve their worksheet differently is the context adapter there.
 *
 * - master / id: the invoice header table and its primary key.
 * - cols: header columns that are named differently per family (logical name -> column).
 *   Columns that only one family has (cpDate, fcaId, manualVendor, paymentStatus) are listed
 *   for that family only. Every other header column has the same name in both tables.
 * - lines: Other Add / Other Less rows (`cost` = rows carry a cost type in ORC_ID,
 *   `amountOnly` = a row without an amount is not saved).
 * - clubs: Spot-only clubbed demurrage / other income table. adj: TC-only Add / Less Adjustment table.
 * - draftKey: header columns that identify the open draft (STATUS < 5) together with COMID.
 * - listScope: 'comid' lists every saved invoice of the nomination, 'draftKey' only the ones
 *   that share the draft key.
 * - approval: approval_matrix flags. alertIdentify / redirect: alert_master identity and PHP page.
 * - required: payload fields the save rejects when blank.
 * - listOrder: ORDER BY of the saved invoices list.
 * - extraColumns(values) / insertColumns(values): header columns the family writes beyond the
 *   shared set (on insert and update / on insert only).
 * - serverTotals: always recompute the totals on the server (Spot accepts the posted ones).
 * - lockApproved: a save by id is refused once the invoice is approved or cancelled.
 */
const SPOT_INV_TYPES = [
  { id: 'Interim', name: 'Interim' },
  { id: 'Final', name: 'Final' },
];

// Legacy getInvoiceType() option values (fn:14583). "Debit Note" and "Credit Note" are posted
// and stored as Debit / Credit.
const TC_INV_TYPES = [
  { id: 'Interim', name: 'Interim' },
  { id: 'Final', name: 'Final' },
  { id: 'Memo', name: 'Memo' },
  { id: 'Debit', name: 'Debit Note' },
  { id: 'Credit', name: 'Credit Note' },
  { id: 'Adjustment', name: 'Adjustment' },
  { id: 'PFHS', name: 'PFHS' },
  { id: 'FHS2', name: 'FHS - 2' },
];

const SPOT_CURRENCIES = [
  { id: 'EURO', name: 'EURO' },
  { id: 'USD', name: 'USD' },
  { id: 'AUD', name: 'AUD' },
  { id: 'GBP', name: 'GBP' },
  { id: 'INR', name: 'INR' },
  { id: 'AED', name: 'AED' },
  { id: 'JPY', name: 'JPY' },
  { id: 'SGD', name: 'SGD' },
  { id: 'ZAR', name: 'ZAR' },
];

// Legacy getCurrencyList() (fn:15823).
const TC_CURRENCIES = [
  { id: 'EURO', name: 'Euro (EUR)' },
  { id: 'USD', name: 'United States Dollar (USD)' },
  { id: 'AUD', name: 'Australian dollar (AUD)' },
  { id: 'GBP', name: 'United Kingdom Pound (GBP)' },
  { id: 'INR', name: 'Indian Rupee (INR)' },
  { id: 'AED', name: 'Emirati Dirham (AED)' },
  { id: 'JPY', name: 'Japanese Yen (JPY)' },
  { id: 'SGD', name: 'Singapore Doller (SGD)' },
  { id: 'ZAR', name: 'South Africa Rand(ZAR)' },
  { id: 'MAD', name: 'Moroccan Dirham(MAD)' },
  { id: 'NZD', name: 'New Zealand Dollar (NZD)' },
];

export const OTHER_INVOICE_STORES = {
  spot: {
    profile: 'spot',
    master: 'other_invoice_master',
    id: 'INVOICEID',
    cols: {
      invoiceNo: 'MESSAGE',
      invType: 'I_TYPE',
      date: 'DATE',
      remarks: 'REMARKS',
      bank: 'NOB',
      ident: 'P_TYPE',
      gross: 'GROSS_AMT',
      net: 'NET_PAYABLE',
      cpDate: 'CPDATE',
      fcaId: 'FCAID',
      manualVendor: 'MANUAL_VENDOR_NAME',
      paymentStatus: 'PAYMENT_STATUS',
    },
    lines: { table: 'other_invoice_slave', pk: null, cost: false, amountOnly: false },
    clubs: { table: 'other_invoice_slave1' },
    adj: null,
    draftKey: ['VENDOR', 'P_TYPE'],
    listScope: 'comid',
    listOrder: 'm.INVOICEID DESC',
    extraColumns: (v) => ({
      CPDATE: v.cpDate,
      FCAID: v.fcaId,
      MANUAL_VENDOR_NAME: v.manualVendorName,
      PAYMENT_STATUS: v.paymentStatus,
    }),
    insertColumns: () => ({}),
    approval: {
      creator: 'INI_FREIGHT_CHK_CRETR',
      app1: 'INI_FREIGHT_CHK_APP_1',
      app2: 'INI_FREIGHT_CHK_APP_2',
      acc: 'INI_FREIGHT_CHK_ACC',
    },
    alertIdentify: 'OTHER INVOICE',
    redirect: 'invoice_others.php',
    invTypes: SPOT_INV_TYPES,
    currencies: SPOT_CURRENCIES,
    required: ['shipOwner', 'invoiceNo', 'invoiceDate'],
    fallbackByInvoiceNo: true,
    lockApproved: false,
    fixtureLimits: { vc: 400, tc: 200 },
    serverTotals: false,
    receipt: {
      repeatable: false,
      setPaymentStatus: true,
      remarksRequired: false,
      statusSql: 'STATUS <> 8',
    },
    cancel: {
      mgmtOnly: true,
      requireStatus: null,
      copyAdj: false,
      // Spot copies this subset of the header onto the Credit row.
      copyColumns: [
        'COMID', 'MODULEID', 'MCOMPANYID', 'DATE', 'PAYMENT_NO', 'P_TYPE', 'NOB',
        'P_REMARKS', 'P_AMT', 'P_DATE', 'MESSAGE', 'MESSAGE_NO', 'VENDOR',
        'GROSS_AMT', 'BROKERAGE', 'CPDATE', 'FCAID', 'REMARKS', 'EXCHANGE_RATE',
        'PAYMENT_TERMS', 'NET_PAYABLE', 'ATTACHMENTS', 'ATTACHMENTS_NAME', 'ATTEN',
        'DUE_DATE', 'EXCHANGE_DATE', 'EXCHANGE_CURRENCY', 'SHIP_OWNER',
        'RDOTAXAPPLICABLE', 'RDOVATGST', 'SGST_PERCENT', 'CGST_PERCENT', 'IGST_PERCENT',
        'VAT_PERCENT', 'NET_PAYABLE_TAX', 'SGST_PERCENT_AMOUNT', 'CGST_PERCENT_AMOUNT',
        'IGST_PERCENT_AMOUNT', 'VAT_PERCENT_AMOUNT', 'APPROVERS', 'CREATOR',
        'UPLOAD', 'UPLOAD_NAME',
      ],
    },
    reopen: true,
    hardDelete: true,
    pdf: 'spot',
  },
  tc: {
    profile: 'tc',
    master: 'invoice_tcother_master',
    id: 'INVOICEID',
    cols: {
      invoiceNo: 'INVOICE_NO',
      invType: 'INVOICE_TYPE',
      date: 'INVOICE_DATE',
      remarks: 'DESCRIPTION',
      bank: 'BANKINGID',
      ident: 'INV_IDENTITY',
      gross: 'AMOUNT',
      net: 'FINAL_AMOUNT',
    },
    lines: { table: 'invoice_tcother_slave1', pk: 'INVOICE_SLAVE1ID', cost: true, amountOnly: true },
    clubs: null,
    adj: { table: 'invoice_tcother_adj', pk: 'INVOICE_SLAVE1ID' },
    // Legacy draft key (otc:866). Two identical Other Expense rows open the same draft.
    draftKey: ['RANDOMID', 'VENDOR', 'INV_IDENTITY', 'SHORT_DESC'],
    listScope: 'draftKey',
    listOrder: 'm.INVOICE_NO, m.INVOICEID',
    // RANDOMID is set on insert only (Legacy never moves an invoice to another trip);
    // SYNC_STATUS flags an approved invoice for the ERP export.
    extraColumns: (v) => ({
      SHORT_DESC: v.shortDesc,
      ...(Number(v.status) === 5 ? { SYNC_STATUS: 1 } : {}),
    }),
    insertColumns: (v) => ({ RANDOMID: v.randomId }),
    approval: {
      creator: 'HIRE_INVOICE_CHK_CRETR',
      app1: 'HIRE_INVOICE_CHK_APP_1',
      app2: 'HIRE_INVOICE_CHK_APP_2',
      acc: 'HIRE_INVOICE_CHK_ACC',
    },
    alertIdentify: 'OTHER TC INVOICE',
    redirect: 'otherinvoicetc.php',
    invTypes: TC_INV_TYPES,
    currencies: TC_CURRENCIES,
    // Legacy validates these client-side on every save (otc:171-307).
    required: [
      'invType', 'atten', 'invoiceNo', 'invoiceDate', 'exchangeRate', 'exchangeDate',
      'exchangeCurrency', 'paymentTerms', 'bank', 'shipOwner',
    ],
    fallbackByInvoiceNo: false,
    // An approved or cancelled invoice can no longer be saved by id.
    lockApproved: true,
    fixtureLimits: null,
    costOptionValue: 'LASER_CODE',
    serverTotals: true,
    // otherinvoicetc.php readonlytextbox (otc:346-368) and getFullClaculation (otc:599-640):
    // IGST excludes SGST/CGST, and tax is taken on the unrounded final amount.
    legacyTax: true,
    receipt: {
      repeatable: true,
      setPaymentStatus: false,
      remarksRequired: true,
      statusSql: 'STATUS = 5',
    },
    cancel: {
      // Legacy has no role gate; the Spot React management gate is kept for both families.
      mgmtOnly: true,
      requireStatus: 5,
      // Legacy drops ORC_ID and the adjustment rows on the Credit copy; Zafira keeps both.
      copyAdj: true,
      copyColumns: [
        'COMID', 'MODULEID', 'MCOMPANYID', 'INVOICE_NO', 'INVOICE_DATE', 'EXCHANGE_RATE',
        'EXCHANGE_CURRENCY', 'PAYMENT_TERMS', 'DESCRIPTION', 'BANKINGID', 'DUE_DATE', 'AMOUNT',
        'FINAL_AMOUNT', 'SHIP_OWNER', 'ATTEN', 'RANDOMID', 'EXCHANGE_DATE', 'INV_IDENTITY',
        'VENDOR', 'SHORT_DESC', 'P_DATE', 'P_AMT', 'P_REMARKS', 'ATTACHMENTS', 'ATTACHMENTS_NAME',
        'RDOTAXAPPLICABLE', 'RDOVATGST', 'SGST_PERCENT', 'CGST_PERCENT', 'IGST_PERCENT',
        'VAT_PERCENT', 'NET_PAYABLE_TAX', 'SGST_PERCENT_AMOUNT', 'CGST_PERCENT_AMOUNT',
        'IGST_PERCENT_AMOUNT', 'VAT_PERCENT_AMOUNT', 'APPROVERS', 'CREATOR', 'UPLOAD', 'UPLOAD_NAME',
      ],
    },
    reopen: false,
    hardDelete: false,
    pdf: 'tc',
  },
};

export function getOtherInvoiceStore(profile = 'spot') {
  const store = OTHER_INVOICE_STORES[profile];
  if (!store) {
    const error = new Error(`Unknown other invoice profile: ${profile}`);
    error.status = 400;
    throw error;
  }
  return store;
}
