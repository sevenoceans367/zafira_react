/**
 * Tables, ids and option lists of the TC Payment Advice (Legacy payment_otherstc.php).
 * Kept apart from the Spot Request Port Cost store on purpose: same lifecycle,
 * different tables, approval columns, alert identity and field set.
 */
export const PAYMENT_ADVICE_STORE = Object.freeze({
  master: 'payment_tcother_master',
  id: 'PAYMENTID',
  lines: 'payment_tcother_slave1',
  linesFk: 'PAYMENTID',
  adj: 'payment_tcother_adj',
  adjFk: 'INVOICEID',
  alertIdentify: 'OTHER TC PAYMENT',
  // Legacy TC payment advice reuses the Hire Statement matrix columns (F:36381, 36394).
  approval: Object.freeze({
    creator: 'HIRE_STSTMENT_CHK_CRETR',
    app1: 'HIRE_STSTMENT_CHK_APP_1',
    app2: 'HIRE_STSTMENT_CHK_APP_2',
    acc: 'HIRE_STSTMENT_CHK_ACC',
  }),
});

/** invtype query value, which is also the stored INV_IDENTITY (G:135, 222, 278, 375). */
export const INV_TYPES = Object.freeze([
  'Hire Income Payment',
  'Brokers Commission',
  'Owner side Broker',
  'Other Payment',
]);

/** getInvoiceType() F:14583. Memo and Adjustment are hidden by Legacy JS (P:196-199). */
export const PAYMENT_TYPES = Object.freeze([
  { id: 'Interim', name: 'Interim' },
  { id: 'Final', name: 'Final' },
  { id: 'Debit Note', name: 'Debit Note' },
  { id: 'Credit Note', name: 'Credit Note' },
  { id: 'PFHS', name: 'PFHS' },
  { id: 'FHS2', name: 'FHS - 2' },
]);

/** Display names for every stored INVOICE_TYPE, including the two Legacy hides (getInvoiceTypeName1, F:35756). */
export const PAYMENT_TYPE_LABELS = Object.freeze({
  Interim: 'Interim',
  Interim2: 'Interim-2',
  Final: 'Final',
  Memo: 'Memo',
  Debit: 'Debit Note',
  'Debit Note': 'Debit Note',
  Credit: 'Credit Note',
  'Credit Note': 'Credit Note',
  Adjustment: 'Adjustment',
  PFHS: 'PFHS',
  FHS2: 'FHS - 2',
});

/** F:15823 */
export const CURRENCIES = Object.freeze([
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
]);

export const PAYMENT_STATUS = Object.freeze({
  hold: 'payment_hold',
  payable: 'payment_payable',
});
