import { AsyncLocalStorage, AsyncResource } from 'node:async_hooks';

/**
 * Database settings — mirrors PHP clsSettings / funConnect()
 *
 * PHP                    →  .env
 * $admin_site            →  DB_HOST
 * $admin_sitedatabase    →  DB_NAME
 * $admin_siteuser        →  DB_USER
 * $admin_sitepass        →  DB_PASSWORD
 */
export const dbConfig = {
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || '',
};

/**
 * The signed-in internal user of the request being handled (PHP $_SESSION['uid']). The auth middleware in
 * routes/api.js sets it; outside a request (boot, scripts, tests) there is none and appContext.userId falls
 * back to the env USER_ID.
 */
const requestUser = new AsyncLocalStorage();
const envUserId = process.env.USER_ID || '1';

export function runAsRequestUser(userId, fn) {
  return requestUser.run({ userId: String(userId) }, fn);
}

/**
 * For Express middleware that calls next() from its own stream callbacks (multer): those callbacks run outside
 * the request's context, so next is bound to it and the route handler still sees the signed-in user.
 */
export function keepRequestUser(middleware) {
  return (req, res, next) => middleware(req, res, AsyncResource.bind(next));
}

/** Session equivalents used in PHP queries ($_SESSION moduleid, company, uid) */
export const appContext = {
  moduleId: process.env.MODULE_ID || '1',
  companyId: process.env.COMPANY_ID || '1',
  /** The signed-in user of the current request; the env USER_ID only outside a request. */
  get userId() {
    return requestUser.getStore()?.userId ?? envUserId;
  },
  userName: process.env.USER_NAME || 'Internal User',
  userType: process.env.USER_TYPE || 'user',
};

export function isMgmtUser() {
  return appContext.userType === 'mgmt_user';
}

/** PHP $_SESSION['COM_SH'] — company compare-sheets feature flag. */
export function compareSheetsEnabled() {
  const flag = process.env.COM_SH;
  if (flag === '0' || flag === 'false') return false;
  if (flag === '1' || flag === 'true') return true;
  return true;
}

export function isDbConfigured() {
  return Boolean(dbConfig.host && dbConfig.database && dbConfig.user);
}
