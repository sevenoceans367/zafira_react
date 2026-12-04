import { Router } from 'express';
import { getRequestUser, resolveRequestIsMgmtUser } from '../services/authService.js';
import {
  deleteTcPaymentAdvice,
  generateTcPaymentAdvicePdf,
  getTcPaymentAdviceForm,
  receiveTcPaymentAdvicePayment,
  reopenTcPaymentAdvice,
  saveTcPaymentAdvice,
} from '../services/tcPaymentAdviceService.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { mapUploadedFiles, ticketUpload } from '../utils/ticketAttachments.js';
import { mergeVesselAttachments, vesselUpload } from '../utils/vesselAttachments.js';

/** TC Payment Advice (/ops-tc/payment-advice) routes, mounted on the vc router. */
const router = Router();
const BASE = '/ops-tc/payment-advice';

const csv = (value) => String(value || '').split(',').map((item) => item.trim()).filter(Boolean);

function onlyMultipart(upload) {
  return (req, res, next) => {
    if (!String(req.headers['content-type'] || '').includes('multipart/form-data')) {
      next();
      return;
    }
    upload(req, res, next);
  };
}

router.get(BASE, asyncHandler(async (req, res) => {
  const user = getRequestUser(req);
  const q = req.query;
  res.json(await getTcPaymentAdviceForm({
    comId: q.comid ?? q.comId,
    page: q.page || '1',
    randomId: q.randomid ?? q.randomId ?? '',
    vendorId: q.vendor ?? q.vendorId,
    amount: q.amount,
    desc: q.desc,
    invType: q.invtype ?? q.invType,
    descId: q.descId ?? q.descid ?? '',
    userId: user?.id,
    mgmtUser: resolveRequestIsMgmtUser(req),
  }));
}, 'Failed to load the TC payment advice.'));

router.post(BASE, vesselUpload, asyncHandler(async (req, res) => {
  const user = getRequestUser(req);
  const body = req.body || {};
  const { attachment, attachmentName } = mergeVesselAttachments(
    csv(body.existingUpload),
    csv(body.existingUploadName),
    req.files || [],
  );
  res.status(201).json(await saveTcPaymentAdvice(
    { ...body, upload: attachment, uploadName: attachmentName },
    { userId: user?.id },
  ));
}, 'Failed to save the TC payment advice.'));

router.post(`${BASE}/:paymentId/payment`, onlyMultipart(ticketUpload), asyncHandler(async (req, res) => {
  const user = getRequestUser(req);
  const body = req.body || {};
  const uploaded = mapUploadedFiles(req.files || []);
  const files = [...csv(body.existingUpload), ...csv(uploaded.attachment)];
  const names = [...csv(body.existingUploadName), ...csv(uploaded.attachmentName)];
  res.json(await receiveTcPaymentAdvicePayment(
    req.params.paymentId,
    {
      amount: body.amount,
      amountEx: body.amountEx,
      paymentDate: body.paymentDate,
      remarks: body.remarks,
      upload: files.join(','),
      uploadName: names.join(','),
    },
    { userId: user?.id, mgmtUser: resolveRequestIsMgmtUser(req) },
  ));
}, 'Failed to save the payment details.'));

router.post(`${BASE}/:paymentId/reopen`, asyncHandler(async (req, res) => {
  if (!resolveRequestIsMgmtUser(req)) {
    res.status(403).json({ message: 'Only management users can reopen payment advices.' });
    return;
  }
  res.json(await reopenTcPaymentAdvice(req.params.paymentId));
}));

router.delete(`${BASE}/:paymentId`, asyncHandler(async (req, res) => {
  if (!resolveRequestIsMgmtUser(req)) {
    res.status(403).json({ message: 'Only management users can delete payment advices.' });
    return;
  }
  res.json(await deleteTcPaymentAdvice(req.params.paymentId));
}));

router.get(`${BASE}/:paymentId/pdf`, asyncHandler(async (req, res) => {
  const { buffer, filename } = await generateTcPaymentAdvicePdf(req.params.paymentId);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(buffer);
}));

export default router;
