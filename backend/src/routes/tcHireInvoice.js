import { Router } from 'express';
import { getRequestUser, resolveRequestIsMgmtUser } from '../services/authService.js';
import {
  calcTcHireInvoice,
  cancelTcHireInvoice,
  deleteTcHireInvoice,
  generateTcHireInvoicePdf,
  getTcHireInvoiceForm,
  receiveTcHireInvoicePayment,
  reopenTcHireInvoice,
  saveTcHireInvoice,
} from '../services/hireInvoiceTcService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { estimateUpload, mapUploadedFiles, ticketUpload } from '../utils/ticketAttachments.js';

/** TC Hire Invoice (/ops-tc/hire-invoice) routes, mounted on the vc router. */
const router = Router();
const BASE = '/ops-tc/hire-invoice';

const csv = (value) => String(value ?? '').split(',').map((s) => s.trim()).filter(Boolean);

router.get(BASE, asyncHandler(async (req, res) => {
  const user = getRequestUser(req);
  res.json(await getTcHireInvoiceForm({
    comId: req.query.comId || req.query.comid,
    randomId: req.query.randomId || req.query.randomid || '',
    invoiceId: req.query.invoiceId || req.query.invoiceid || '',
    page: req.query.page || '1',
    userId: user?.id,
    mgmtUser: resolveRequestIsMgmtUser(req),
  }));
}));

router.post(`${BASE}/calc`, asyncHandler(async (req, res) => {
  getRequestUser(req);
  res.json(await calcTcHireInvoice(req.body || {}));
}));

router.post(BASE, estimateUpload, asyncHandler(async (req, res) => {
  const user = getRequestUser(req);
  const body = { ...(req.body || {}) };
  const kept = csv(body.existingUpload);
  const keptNames = csv(body.existingUploadName);
  const added = mapUploadedFiles(req.files || []);
  body.upload = [...kept, ...csv(added.attachment)].join(',');
  body.uploadName = [...keptNames, ...csv(added.attachmentName)].join(',');
  res.status(201).json(await saveTcHireInvoice(body, { userId: user?.id }));
}));

router.post(`${BASE}/:invoiceId/payment`, ticketUpload, asyncHandler(async (req, res) => {
  const user = getRequestUser(req);
  const body = req.body || {};
  const added = mapUploadedFiles(req.files || []);
  res.json(await receiveTcHireInvoicePayment(req.params.invoiceId, {
    remarks: body.remarks,
    rows: body.rows,
    attachments: [...csv(body.existingAttachments), ...csv(added.attachment)].join(','),
    attachmentNames: [...csv(body.existingAttachmentNames), ...csv(added.attachmentName)].join(','),
  }, { userId: user?.id }));
}));

router.post(`${BASE}/:invoiceId/reopen`, asyncHandler(async (req, res) => {
  if (!resolveRequestIsMgmtUser(req)) {
    res.status(403).json({ message: 'Only management users can reopen hire invoices.' });
    return;
  }
  res.json(await reopenTcHireInvoice(req.params.invoiceId));
}));

router.post(`${BASE}/:invoiceId/cancel`, asyncHandler(async (req, res) => {
  const user = getRequestUser(req);
  res.json(await cancelTcHireInvoice(req.params.invoiceId, { userId: user?.id }));
}));

router.delete(`${BASE}/:invoiceId`, asyncHandler(async (req, res) => {
  if (!resolveRequestIsMgmtUser(req)) {
    res.status(403).json({ message: 'Only management users can delete hire invoices.' });
    return;
  }
  const user = getRequestUser(req);
  res.json(await deleteTcHireInvoice(req.params.invoiceId, { userId: user?.id }));
}));

router.get(`${BASE}/:invoiceId/pdf`, asyncHandler(async (req, res) => {
  getRequestUser(req);
  const { buffer, filename } = await generateTcHireInvoicePdf(req.params.invoiceId);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(buffer);
}));

export default router;
