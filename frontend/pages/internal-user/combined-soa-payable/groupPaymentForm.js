import { formatAmount as groupedAmount } from '../../../utils/amountFormat.js';

export function yearOptions(years = []) {
  return years.map((year) => (
    typeof year === 'object' ? { id: String(year.id), name: year.name || String(year.id) }
      : { id: String(year), name: String(year) }
  ));
}

function amount(value, fallback = 0) {
  const text = String(value ?? '').replace(/,/g, '').trim();
  const parsed = Number(text);
  return text && Number.isFinite(parsed) ? parsed : fallback;
}

export function exchangeRate(value) {
  return amount(value, 1);
}

export function formatAmount(value) {
  return amount(value).toFixed(2);
}

/** 12,189.11: grouped, two decimals (Add Payment grid and totals). */
export function formatMoney(value) {
  return groupedAmount(amount(value));
}

export function exchangeAmount(actual, rate) {
  return amount(actual) * rate;
}

export function lineTotals(lines, rate) {
  return lines.reduce((totals, line) => ({
    estimated: totals.estimated + amount(line.estimated),
    actual: totals.actual + amount(line.actual),
    exchange: totals.exchange + exchangeAmount(line.actual, rate),
  }), { estimated: 0, actual: 0, exchange: 0 });
}

export function paymentFormData(form, files) {
  const body = new FormData();
  body.set('txtPaymentDate', form.paymentDate);
  body.set('selExchangeCurrency', form.exchangeCurrency);
  body.set('txtExchangeDate', form.exchangeDate);
  body.set('txtExchangeRate', form.exchangeRate.trim() || '1');
  body.set('selBankingDetails', form.bankingId);
  body.set('txtRemarks', form.remarks);
  files.forEach((file) => body.append('attach_file', file));
  return body;
}

export function appendPaymentLines(body, lines, isCreate) {
  const payload = lines.map(({ key, reqId, selected, files = [], attachments = [], ...fields }, index) => {
    const fileField = 'attach_file_' + (index + 1);
    files.forEach((file) => body.append(fileField, file));
    const { invoiceAmount, invoiceDate, paymentNo, actual, remarks } = fields;
    return isCreate
      ? { ...fields, key, fileField }
      : { reqId, invoiceAmount, invoiceDate, paymentNo, actual, remarks, fileField,
          keepAttachments: attachments.map(({ file }) => file) };
  });
  body.set('lines', JSON.stringify(payload));
}

/** One key per Add form: a repeated submit of the same form returns the first SOA, not a second one. */
export function newRequestKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
}

/** Today as dd-mm-yyyy (local), the format of every date input on these pages. */
export function todayDmy(now = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return pad(now.getDate()) + '-' + pad(now.getMonth() + 1) + '-' + now.getFullYear();
}

export function formDate(value) {
  const text = String(value ?? '');
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  return iso ? iso[3] + '-' + iso[2] + '-' + iso[1] : text;
}
