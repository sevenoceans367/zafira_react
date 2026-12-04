import { isDbConfigured } from '../config.js';
import {
  dbCalcTcHireInvoice,
  dbCancelTcHireInvoice,
  dbDeleteTcHireInvoice,
  dbGetTcHireInvoiceForm,
  dbReceiveTcHireInvoicePayment,
  dbReopenTcHireInvoice,
  dbSaveTcHireInvoice,
} from './hireInvoiceTcDb.js';
import { generateTcHireInvoicePdf as buildPdf } from './hireInvoiceTcPdfService.js';

function requireDb() {
  if (!isDbConfigured()) {
    throw Object.assign(new Error('Database is not configured.'), { status: 503 });
  }
}

export async function getTcHireInvoiceForm(params = {}) {
  requireDb();
  return dbGetTcHireInvoiceForm(params);
}

export async function calcTcHireInvoice(payload = {}) {
  requireDb();
  return dbCalcTcHireInvoice(payload);
}

export async function saveTcHireInvoice(payload = {}, options = {}) {
  requireDb();
  return dbSaveTcHireInvoice(payload, options);
}

export async function receiveTcHireInvoicePayment(invoiceId, body = {}, options = {}) {
  requireDb();
  return dbReceiveTcHireInvoicePayment(invoiceId, body, options);
}

export async function reopenTcHireInvoice(invoiceId) {
  requireDb();
  return dbReopenTcHireInvoice(invoiceId);
}

export async function cancelTcHireInvoice(invoiceId, options = {}) {
  requireDb();
  return dbCancelTcHireInvoice(invoiceId, options);
}

export async function deleteTcHireInvoice(invoiceId, options = {}) {
  requireDb();
  return dbDeleteTcHireInvoice(invoiceId, options);
}

export async function generateTcHireInvoicePdf(invoiceId) {
  requireDb();
  return buildPdf(invoiceId);
}
