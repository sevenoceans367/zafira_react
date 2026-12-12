import { Router } from 'express';
import {
  cancelCoa,
  createCargoRelet,
  createCoa,
  deleteCoaVoyage,
  deleteCargoRelet,
  getCargoRelet,
  getCoa,
  getCoaLookups,
  getCoaNominations,
  getNextCargoReletNo,
  listCargoRelets,
  listCoaOperators,
  listCoaPostfixPics,
  listCoaOpsVoyages,
  listRunningCoas,
  moveVoyageToHistory,
  moveVoyageToPostOps,
  saveMonthlyRemarks,
  sendCoaVoyageToOps,
  updateCargoRelet,
  updateCoa,
  updateCoaOpsOperator,
} from '../services/coaService.js';
import { resolveRequestIsMgmtUser } from '../services/authService.js';

const router = Router();

function asyncHandler(handler) {
  return async (req, res) => {
    try {
      await handler(req, res);
    } catch (error) {
      console.error(error);
      res.status(error.status || 500).json({
        message: error.message || 'COA request failed.',
      });
    }
  };
}

router.get('/lookups', asyncHandler(async (_req, res) => {
  res.json(await getCoaLookups());
}));

router.get('/running', asyncHandler(async (req, res) => {
  res.json(await listRunningCoas({
    selBType: req.query.selBType,
    page: Number(req.query.page) || 1,
    pageSize: Number(req.query.pageSize) || 10,
    search: req.query.search || '',
    status: req.query.status || '1',
  }));
}));

router.get('/running/:coaId', asyncHandler(async (req, res) => {
  const data = await getCoa(req.params.coaId);
  if (!data) return res.status(404).json({ message: 'COA not found.' });
  return res.json(data);
}));

router.post('/running', asyncHandler(async (req, res) => {
  res.json(await createCoa(req.body || {}));
}));

router.put('/running/:coaId', asyncHandler(async (req, res) => {
  res.json(await updateCoa(req.params.coaId, req.body || {}));
}));

router.post('/running/:coaId/cancel', asyncHandler(async (req, res) => {
  res.json(await cancelCoa(req.params.coaId, req.body?.remarks || ''));
}));

router.put('/running/:coaId/monthly-remarks', asyncHandler(async (req, res) => {
  res.json(await saveMonthlyRemarks(req.params.coaId, req.body?.remarks || []));
}));

router.get('/running/:coaId/nominations', asyncHandler(async (req, res) => {
  res.json(await getCoaNominations(req.params.coaId, { selBType: req.query.selBType || '' }));
}));

router.delete('/running/:coaId/voyages/:fcaId', asyncHandler(async (req, res) => {
  res.json(await deleteCoaVoyage(req.params.coaId, req.params.fcaId));
}));

router.post('/running/:coaId/voyages/:fcaId/send-to-ops', asyncHandler(async (req, res) => {
  res.json(await sendCoaVoyageToOps(req.params.coaId, req.params.fcaId, req.body?.operatorId ?? ''));
}));

router.get('/postfix-pics', asyncHandler(async (_req, res) => {
  res.json(await listCoaPostfixPics());
}));

router.get('/operators', asyncHandler(async (_req, res) => {
  res.json(await listCoaOperators());
}));

router.get('/cargo-relets', asyncHandler(async (req, res) => {
  res.json(await listCargoRelets({
    selBType: req.query.selBType,
    page: Number(req.query.page) || 1,
    pageSize: Number(req.query.pageSize) || 10,
    search: req.query.search || '',
    coaId: req.query.coaId || '',
    status: req.query.status || '',
    view: req.query.view || 'business',
  }));
}));

router.get('/cargo-relets/next-number', asyncHandler(async (req, res) => {
  res.json(await getNextCargoReletNo({
    selBType: req.query.selBType,
    businessTypeId: req.query.businessTypeId || req.query.selBType,
    coaId: req.query.coaId || '',
    standalone: req.query.standalone,
    standaloneOnly: req.query.standaloneOnly,
  }));
}));

router.get('/cargo-relets/:fcaId', asyncHandler(async (req, res) => {
  const data = await getCargoRelet(req.params.fcaId);
  if (!data) return res.status(404).json({ message: 'Cargo relet not found.' });
  return res.json(data);
}));

router.post('/cargo-relets', asyncHandler(async (req, res) => {
  res.json(await createCargoRelet(req.body || {}));
}));

router.put('/cargo-relets/:fcaId', asyncHandler(async (req, res) => {
  res.json(await updateCargoRelet(req.params.fcaId, req.body || {}));
}));

router.delete('/cargo-relets/:fcaId', asyncHandler(async (req, res) => {
  res.json(await deleteCargoRelet(req.params.fcaId));
}));

router.get('/ops', asyncHandler(async (req, res) => {
  const result = await listCoaOpsVoyages({
    selBType: req.query.selBType,
    status: req.query.status || '1',
    page: Number(req.query.page) || 1,
    pageSize: Number(req.query.pageSize) || 10,
    search: req.query.search || '',
    fromDate: req.query.fromDate || '',
    toDate: req.query.toDate || '',
  });
  // Management users change the operator and must pick a Postfix PIC on Post Ops (Legacy iutype check).
  res.json({ ...result, mgmtUser: resolveRequestIsMgmtUser(req) });
}));

// Legacy shows the operator dropdown on COA In Ops / Post Ops to management users only.
router.patch('/ops/:comId/operator', asyncHandler(async (req, res) => {
  if (!resolveRequestIsMgmtUser(req)) {
    res.status(403).json({ message: 'Only management users can change the operator.' });
    return;
  }
  res.json(await updateCoaOpsOperator(req.params.comId, req.body?.operatorId));
}));

router.post('/ops/:comId/post-ops', asyncHandler(async (req, res) => {
  const isMgmtUser = resolveRequestIsMgmtUser(req);
  const postfixPicId = isMgmtUser ? String(req.body?.postfixPicId ?? '').trim() : '';
  if (isMgmtUser && !postfixPicId) {
    res.status(400).json({ message: 'Please select a Postfix PIC before proceeding.' });
    return;
  }
  res.json(await moveVoyageToPostOps(req.params.comId, { postfixPicId }));
}));

router.post('/ops/:comId/history', asyncHandler(async (req, res) => {
  res.json(await moveVoyageToHistory(req.params.comId));
}));

export default router;
