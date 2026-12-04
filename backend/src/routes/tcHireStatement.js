import { Router } from 'express';
import { getRequestUser, resolveRequestIsMgmtUser } from '../services/authService.js';
import {
  deleteTcHireStatementRecord,
  getTcHireStatementForm,
  receiveTcHireStatementPayment,
  reopenTcHireStatementRecord,
  saveTcHireStatementForm,
  tcHireProvisionalPdf,
  tcHireStatementPdf,
} from '../services/hireStatementTcService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { mergeVesselAttachments, vesselUpload } from '../utils/vesselAttachments.js';

/** TC Hire Statement (/ops-tc/hire-statement) routes, mounted on the vc router. */
const router = Router();

const BASE = '/ops-tc/hire-statement';

/** Multipart bodies carry the form as one JSON `payload` field next to the uploaded files. */
function readPayload(body = {}) {
  if (typeof body.payload === 'string') {
    try {
      return { ...body, ...JSON.parse(body.payload) };
    } catch {
      throw Object.assign(new Error('Invalid payload.'), { status: 400 });
    }
  }
  return { ...body };
}

const splitList = (value) => String(value || '').split(',').map((item) => item.trim()).filter(Boolean);

const actor = (req) => ({
  userId: getRequestUser(req)?.id,
  mgmtUser: resolveRequestIsMgmtUser(req),
});

router.get(BASE, asyncHandler(async (req, res) => {
  res.json(await getTcHireStatementForm({
    comId: req.query.comId || req.query.comid,
    randomId: req.query.randomId || req.query.randomid || '',
    page: req.query.page || '1',
    invoiceId: req.query.invoiceId || req.query.invoiceid || '',
    ...actor(req),
  }));
}));

router.post(BASE, vesselUpload, asyncHandler(async (req, res) => {
  const body = readPayload(req.body);
  const { attachment, attachmentName } = mergeVesselAttachments(
    splitList(body.upload),
    splitList(body.uploadName),
    req.files || [],
  );
  res.status(201).json(await saveTcHireStatementForm(
    { ...body, upload: attachment, uploadName: attachmentName },
    actor(req),
  ));
}));

router.get(`${BASE}/provisional-pdf`, asyncHandler(async (req, res) => {
  const { buffer, filename } = await tcHireProvisionalPdf(
    req.query.comId || req.query.comid,
    req.query.randomId || req.query.randomid || '',
  );
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(buffer);
}));

router.post(`${BASE}/:invoiceId/payment`, vesselUpload, asyncHandler(async (req, res) => {
  const body = readPayload(req.body);
  const { attachment, attachmentName } = mergeVesselAttachments(
    splitList(body.upload),
    splitList(body.uploadName),
    req.files || [],
  );
  res.json(await receiveTcHireStatementPayment(req.params.invoiceId, {
    amount: body.amount,
    paymentDate: body.paymentDate || body.date,
    remarks: body.remarks || '',
    upload: attachment,
    uploadName: attachmentName,
  }, actor(req)));
}));

router.post(`${BASE}/:invoiceId/reopen`, asyncHandler(async (req, res) => {
  res.json(await reopenTcHireStatementRecord(req.params.invoiceId, actor(req)));
}));

router.delete(`${BASE}/:invoiceId`, asyncHandler(async (req, res) => {
  res.json(await deleteTcHireStatementRecord(req.params.invoiceId, actor(req)));
}));

router.get(`${BASE}/:invoiceId/pdf`, asyncHandler(async (req, res) => {
  const { buffer, filename } = await tcHireStatementPdf(req.params.invoiceId);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(buffer);
}));

export default router;
