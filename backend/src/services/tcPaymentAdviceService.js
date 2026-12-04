import { isDbConfigured } from '../config.js';
import {
  dbDeleteTcPaymentAdvice,
  dbGetTcPaymentAdviceForm,
  dbReceiveTcPaymentAdvicePayment,
  dbReopenTcPaymentAdvice,
  dbSaveTcPaymentAdvice,
} from './tcPaymentAdviceDb.js';
import { generateTcPaymentAdvicePdf as buildPdf } from './tcPaymentAdvicePdfService.js';

function requireDb() {
  if (!isDbConfigured()) {
    const error = new Error('Database is not configured.');
    error.status = 503;
    throw error;
  }
}

export async function getTcPaymentAdviceForm(params = {}) {
  requireDb();
  return dbGetTcPaymentAdviceForm(params);
}

export async function saveTcPaymentAdvice(payload = {}, options = {}) {
  requireDb();
  return dbSaveTcPaymentAdvice(payload, options);
}

export async function receiveTcPaymentAdvicePayment(paymentId, body = {}, options = {}) {
  requireDb();
  return dbReceiveTcPaymentAdvicePayment(paymentId, body, options);
}

export async function reopenTcPaymentAdvice(paymentId) {
  requireDb();
  return dbReopenTcPaymentAdvice(paymentId);
}

export async function deleteTcPaymentAdvice(paymentId) {
  requireDb();
  return dbDeleteTcPaymentAdvice(paymentId);
}

export async function generateTcPaymentAdvicePdf(paymentId) {
  requireDb();
  return buildPdf(paymentId);
}
