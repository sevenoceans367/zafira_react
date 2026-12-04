import path from 'path';
import { Router } from 'express';
import multer from 'multer';
import { getRequestUser, resolveRequestIsMgmtUser } from '../services/authService.js';
import { normalizeVariant } from '../services/combinedSoaPayableDb.js';
import {
  createGroupPayment,
  getGroupPaymentDetail,
  getGroupPaymentLookups,
  listCombinedSoaPayable,
  listGroupPaymentCostLines,
  reopenGroupPayment,
  updateGroupPayment,
} from '../services/combinedSoaPayableService.js';
import { attachmentDir } from '../utils/ticketAttachments.js';

const router = Router();

/** Header files arrive as attach_file, line files under the line's fileField (e.g. attach_file_3). */
const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, attachmentDir),
    filename: (_req, file, cb) => {
      const safeName = path.basename(file.originalname).replace(/[^a-zA-Z0-9._-]/g, '_');
      cb(null, `${Date.now()}_${Math.round(Math.random() * 1e6)}_${safeName}`);
    },
  }),
  limits: { files: 50, fileSize: 25 * 1024 * 1024 },
}).any();

function withUpload(req, res, next) {
  const ct = String(req.headers['content-type'] || '');
  if (!ct.includes('multipart/form-data')) {
    next();
    return;
  }
  upload(req, res, (err) => {
    if (err) {
      res.status(400).json({ message: err.message || 'Upload failed.' });
      return;
    }
    next();
  });
}

function handle(fn, fallbackMessage) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (error) {
      const status = error.status || 500;
      if (status >= 500) console.error(error);
      res.status(status).json({ message: error.message || fallbackMessage });
    }
  };
}

function listParams(req) {
  return {
    search: req.query.search || '',
    year: req.query.year || '',
    page: Number(req.query.page) || 1,
    pageSize: Number(req.query.pageSize) || 50,
    userId: getRequestUser(req)?.id,
    mgmtUser: resolveRequestIsMgmtUser(req),
  };
}

/** :variant must be spot or tc. */
function variantParam(req, res) {
  const raw = String(req.params.variant || '').toLowerCase();
  const variant = raw === 'spot' || raw === 'tc' ? normalizeVariant(raw) : null;
  if (!variant) res.status(404).json({ message: 'Unknown group payment type.' });
  return variant;
}

function soaIdParam(req, res) {
  const soaId = Number(req.params.soaId);
  if (!Number.isInteger(soaId) || soaId <= 0) {
    res.status(404).json({ message: 'Group payment not found.' });
    return null;
  }
  return soaId;
}

router.get('/', handle(async (req, res) => {
  res.json(await listCombinedSoaPayable({ ...listParams(req), variant: 'spot' }));
}, 'Failed to load Group Payments.'));

router.get('/tc', handle(async (req, res) => {
  res.json(await listCombinedSoaPayable({ ...listParams(req), variant: 'tc' }));
}, 'Failed to load TC Group Payments.'));

router.get('/all', handle(async (req, res) => {
  res.json(await listCombinedSoaPayable({ ...listParams(req), variant: 'all' }));
}, 'Failed to load Group Payments.'));

const lookups = handle(async (req, res) => {
  const variant = normalizeVariant(req.query.contractType) || 'spot';
  res.json(await getGroupPaymentLookups({ variant, userId: getRequestUser(req)?.id }));
}, 'Failed to load the Group Payment form.');
router.get('/lookups', lookups);
router.get('/new', lookups);

router.get('/cost-lines', handle(async (req, res) => {
  const variant = normalizeVariant(req.query.contractType) || 'spot';
  res.json(await listGroupPaymentCostLines({
    variant,
    selVendor: req.query.selVendor || '',
    selYear: req.query.selYear || '',
    businessType: req.query.businessType || '',
  }));
}, 'Failed to load cost lines.'));

function createHandler(variant) {
  return handle(async (req, res) => {
    const data = await createGroupPayment({
      variant,
      body: req.body || {},
      files: req.files || [],
      userId: getRequestUser(req)?.id,
    });
    res.status(201).json(data);
  }, 'Failed to create the group payment.');
}

router.post('/', withUpload, createHandler('spot'));
router.post('/tc', withUpload, createHandler('tc'));

router.get('/:variant/:soaId/pdf', handle(async (req, res) => {
  const variant = variantParam(req, res);
  if (!variant) return;
  const soaId = soaIdParam(req, res);
  if (!soaId) return;
  let generate;
  try {
    ({ generateCombinedSoaPayablePdf: generate } = await import('../services/combinedSoaPayablePdfService.js'));
  } catch (error) {
    if (error?.code !== 'ERR_MODULE_NOT_FOUND') throw error;
  }
  if (typeof generate !== 'function') {
    res.status(501).json({ message: 'Group Payment PDF is not available yet.' });
    return;
  }
  const { buffer, filename } = await generate({ variant, soaId });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${String(filename || `group-payment-${soaId}.pdf`).replace(/"/g, '')}"`);
  res.send(buffer);
}, 'Failed to generate the PDF.'));

router.get('/:variant/:soaId', handle(async (req, res) => {
  const variant = variantParam(req, res);
  if (!variant) return;
  const soaId = soaIdParam(req, res);
  if (!soaId) return;
  res.json(await getGroupPaymentDetail({
    variant,
    soaId,
    userId: getRequestUser(req)?.id,
    mgmtUser: resolveRequestIsMgmtUser(req),
  }));
}, 'Failed to load the group payment.'));

router.put('/:variant/:soaId', withUpload, handle(async (req, res) => {
  const variant = variantParam(req, res);
  if (!variant) return;
  const soaId = soaIdParam(req, res);
  if (!soaId) return;
  res.json(await updateGroupPayment({
    variant,
    soaId,
    body: req.body || {},
    files: req.files || [],
    userId: getRequestUser(req)?.id,
    mgmtUser: resolveRequestIsMgmtUser(req),
  }));
}, 'Failed to save the group payment.'));

router.post('/:variant/:soaId/reopen', handle(async (req, res) => {
  const variant = variantParam(req, res);
  if (!variant) return;
  const soaId = soaIdParam(req, res);
  if (!soaId) return;
  if (!resolveRequestIsMgmtUser(req)) {
    res.status(403).json({ message: 'Only management users can re-open group payments.' });
    return;
  }
  res.json(await reopenGroupPayment({ variant, soaId }));
}, 'Failed to re-open the group payment.'));

export default router;
