import { isDbConfigured } from '../config.js';
import {
  dbCreateCombinedSoaPayable,
  dbGetCombinedSoaPayableCreatorAccess,
  dbGetCombinedSoaPayableDetail,
  dbGetGroupPaymentLookups,
  dbListCombinedSoaPayable,
  dbListGroupPaymentCostLines,
  dbReopenCombinedSoaPayable,
  dbUpdateCombinedSoaPayable,
  httpError,
  mapCombinedSoaPayableStatus,
} from './combinedSoaPayableDb.js';

/** Every Group Payments endpoint reads or writes the Legacy tables; there is no mock mode. */
function requireDb() {
  if (!isDbConfigured()) {
    throw httpError(503, 'Group Payments need the database; it is not configured on this server.');
  }
}

/** variant: 'spot' | 'tc' | 'all'. */
export async function listCombinedSoaPayable(params = {}) {
  requireDb();
  const variant = ['tc', 'all'].includes(params.variant) ? params.variant : 'spot';
  const data = await dbListCombinedSoaPayable({ ...params, variant });
  const canCreate = await dbGetCombinedSoaPayableCreatorAccess(params.userId);
  return { ...data, canCreate, isMgmtUser: Boolean(params.mgmtUser), variant };
}

export async function getGroupPaymentLookups(params = {}) {
  requireDb();
  return dbGetGroupPaymentLookups(params);
}

export async function listGroupPaymentCostLines(params = {}) {
  requireDb();
  return dbListGroupPaymentCostLines(params);
}

export async function createGroupPayment(params = {}) {
  requireDb();
  return dbCreateCombinedSoaPayable(params);
}

export async function getGroupPaymentDetail(params = {}) {
  requireDb();
  return dbGetCombinedSoaPayableDetail(params);
}

export async function updateGroupPayment(params = {}) {
  requireDb();
  return dbUpdateCombinedSoaPayable(params);
}

export async function reopenGroupPayment(params = {}) {
  requireDb();
  return dbReopenCombinedSoaPayable(params);
}

export { mapCombinedSoaPayableStatus };
