import { isDbConfigured } from '../config.js';
import {
  dbCancelOtherInvoice,
  dbDeleteOtherInvoice,
  dbGetBankingDetail,
  dbGetOtherInvoiceForm,
  dbReceiveOtherInvoicePayment,
  dbReopenOtherInvoice,
  dbSaveOtherInvoice,
} from './otherInvoiceDb.js';
import { generateOtherInvoicePdf as buildOtherInvoicePdf } from './otherInvoicePdfService.js';

function requireDb() {
  if (!isDbConfigured()) {
    const error = new Error('Database is not configured.');
    error.status = 503;
    throw error;
  }
}

export async function getOtherInvoiceForm(params = {}, profile = 'spot') {
  requireDb();
  return dbGetOtherInvoiceForm(params, profile);
}

export async function saveOtherInvoice(payload = {}, options = {}, profile = 'spot') {
  requireDb();
  return dbSaveOtherInvoice(payload, options, profile);
}

export async function getOtherInvoiceBanking(bdId) {
  requireDb();
  return dbGetBankingDetail(bdId);
}

export async function receiveOtherInvoicePayment(invoiceId, body = {}, options = {}, profile = 'spot') {
  requireDb();
  return dbReceiveOtherInvoicePayment(invoiceId, body, options.userId, profile);
}

export async function cancelOtherInvoice(invoiceId, options = {}, profile = 'spot') {
  requireDb();
  return dbCancelOtherInvoice(invoiceId, options.userId, profile);
}

export async function reopenOtherInvoice(invoiceId, profile = 'spot') {
  requireDb();
  return dbReopenOtherInvoice(invoiceId, profile);
}

export async function deleteOtherInvoice(invoiceId, profile = 'spot') {
  requireDb();
  return dbDeleteOtherInvoice(invoiceId, profile);
}

export async function generateOtherInvoicePdf(invoiceId, profile = 'spot') {
  requireDb();
  return buildOtherInvoicePdf(invoiceId, profile);
}
