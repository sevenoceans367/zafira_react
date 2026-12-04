import { isDbConfigured } from '../config.js';
import { getPool } from '../db.js';
import {
  deleteTcHireStatement,
  loadTcHireForm,
  receiveTcHirePayment,
  reopenTcHireStatement,
  saveTcHireStatement,
} from './hireStatementTcDb.js';
import { generateTcHireProvisionalPdf, generateTcHireStatementPdf } from './hireStatementTcPdfService.js';

function requireDb() {
  if (!isDbConfigured()) {
    throw Object.assign(new Error('Database is not configured.'), { status: 503 });
  }
}

export async function getTcHireStatementForm(params = {}) {
  requireDb();
  if (!params.comId) throw Object.assign(new Error('COMID is required.'), { status: 400 });
  return loadTcHireForm(getPool(), params);
}

export async function saveTcHireStatementForm(payload = {}, options = {}) {
  requireDb();
  return saveTcHireStatement(payload, options);
}

export async function receiveTcHireStatementPayment(invoiceId, body = {}, options = {}) {
  requireDb();
  return receiveTcHirePayment(invoiceId, body, options);
}

export async function reopenTcHireStatementRecord(invoiceId, options = {}) {
  requireDb();
  return reopenTcHireStatement(invoiceId, options);
}

export async function deleteTcHireStatementRecord(invoiceId, options = {}) {
  requireDb();
  return deleteTcHireStatement(invoiceId, options);
}

export async function tcHireStatementPdf(invoiceId) {
  requireDb();
  return generateTcHireStatementPdf(invoiceId);
}

export async function tcHireProvisionalPdf(comId, randomId) {
  requireDb();
  return generateTcHireProvisionalPdf(comId, randomId);
}
