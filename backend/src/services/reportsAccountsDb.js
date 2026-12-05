import { appContext, isMgmtUser } from '../config.js';
import { getPool } from '../db.js';
import { formatDateDMY, parsePeriodDate } from './estimateListMappers.js';

const MODULE_ID = process.env.VC_MODULE_ID || process.env.MODULE_ID || appContext.moduleId;
const COMPANY_ID = process.env.COMPANY_ID || appContext.companyId;

function safeDate(value) {
  const formatted = formatDateDMY(value);
  if (!formatted || formatted.startsWith('01-01-1970')) return '';
  return formatted;
}

function estimateTypeFilter(selBType, alias = 'm') {
  const value = String(selBType || '').trim();
  if (!value) return { sql: '', params: [] };
  return { sql: ` AND ${alias}.ESTIMATE_TYPE = ? `, params: [value] };
}

function coaSpotClause(selCOASpot, masterAlias = 'm', compareAlias = 'c') {
  // PHP sometimes uses master.COAID; compare uses COAAID — support both patterns via compare
  if (String(selCOASpot) === '2') return ` AND ${compareAlias}.COAAID IS NOT NULL `;
  if (String(selCOASpot) === '1') return ` AND ${compareAlias}.COAAID IS NULL `;
  return '';
}

/** sopf/options.php getAgingPayableReport l.30503-30529: invoice-date windows in server-local dates. */
export function agingDateRange(selDateType, now = new Date()) {
  const type = String(selDateType || '1');
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const daysAgo = (n) => {
    const d = new Date(now);
    d.setDate(d.getDate() - n);
    return d;
  };
  if (type === '2') return { mode: 'between', from: ymd(daysAgo(30)), to: ymd(now) };
  if (type === '3') return { mode: 'between', from: ymd(daysAgo(60)), to: ymd(daysAgo(30)) };
  if (type === '4') return { mode: 'between', from: ymd(daysAgo(90)), to: ymd(daysAgo(60)) };
  if (type === '5') return { mode: 'before', from: ymd(daysAgo(90)) };
  return { mode: 'all' };
}

function agingDateSql(range, column) {
  if (range.mode === 'between') return { sql: ` AND ${column} BETWEEN ? AND ?`, params: [range.from, range.to] };
  if (range.mode === 'before') return { sql: ` AND ${column} < ?`, params: [range.from] };
  return { sql: '', params: [] };
}

/** PHP strtotime of a DATE/DATETIME value (Date or 'Y-m-d[ H:i:s]' / 'd-m-Y'); null for blank/zero/1970. */
export function legacyTimestamp(value) {
  if (value == null || value === '') return null;
  let date = null;
  if (value instanceof Date) {
    date = value;
  } else {
    const str = String(value).trim();
    const ymd = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
    const dmy = str.match(/^(\d{1,2})-(\d{1,2})-(\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
    if (ymd) date = new Date(+ymd[1], +ymd[2] - 1, +ymd[3], +(ymd[4] || 0), +(ymd[5] || 0), +(ymd[6] || 0));
    else if (dmy) date = new Date(+dmy[3], +dmy[2] - 1, +dmy[1], +(dmy[4] || 0), +(dmy[5] || 0), +(dmy[6] || 0));
  }
  if (!date || Number.isNaN(date.getTime()) || date.getFullYear() < 1971) return null;
  return date.getTime();
}

/** sopf/options.php l.30616-30625: ceil(|(P_DATE or today) − INVOICE_DATE| / 86400). */
export function agingDelayDays(invoiceDate, paidDate, now = new Date()) {
  const start = legacyTimestamp(invoiceDate);
  if (start == null) return '';
  const paid = legacyTimestamp(paidDate);
  const endDay = paid != null ? new Date(paid) : now;
  const end = new Date(endDay.getFullYear(), endDay.getMonth(), endDay.getDate()).getTime();
  return Math.ceil(Math.abs(end - start) / 86400000);
}

/** sopf/options.php aging receivables: STATUS 0 Open, 1 Closed, otherwise Cancelled. */
function agingStatusLabel(status) {
  if (Number(status) === 0) return 'Open';
  if (Number(status) === 1) return 'Closed';
  return 'Cancelled';
}

function agingAmounts(invoiced, paid) {
  const inv = Number(invoiced) || 0;
  const amt = Number(paid) || 0;
  return { invoiced: inv.toFixed(2), paid: amt.toFixed(2), difference: (inv - amt).toFixed(2) };
}

/** sopf/options.php getProfitabilityReport l.31261-31269 (latest cost sheet values). */
export function profitabilityAmounts(sheet = {}, ddc = {}) {
  const earnings = (Number(sheet.REVENUES_FREIGHT) || 0)
    + (Number(ddc.DDCDP_NETCOST) || 0)
    + (Number(ddc.DDCLP_NETCOST) || 0);
  const expense = (Number(sheet.TOTAL_ORC_EXP_AMT) || 0)
    + (Number(sheet.PORT_EXPENSES) || 0)
    + (Number(sheet.BUNKER_EXPENSES) || 0)
    + (Number(sheet.HIREAGE_NETT_AMT) || 0);
  return { earnings, expense, net: earnings - expense };
}

async function vendorName(pool, code) {
  if (!code) return '';
  const [[row]] = await pool.query(
    'SELECT NAME FROM vendor_master WHERE CODE = ? LIMIT 1',
    [code],
  );
  return row?.NAME || '';
}

async function companyName(pool) {
  const [[row]] = await pool.query(
    'SELECT COMPANY_NAME FROM company_master WHERE COMPANYID = ? LIMIT 1',
    [COMPANY_ID],
  );
  return row?.COMPANY_NAME || '';
}

async function vesselName(pool, vesselImoId) {
  if (!vesselImoId) return '';
  const [[row]] = await pool.query(
    'SELECT VESSEL_NAME FROM vessel_imo_master WHERE VESSEL_IMO_ID = ? LIMIT 1',
    [vesselImoId],
  );
  return row?.VESSEL_NAME || '';
}

/** PHP getLatestCostSheetID + viewFreightCostEstimationTempleteRecordsNew (highest FCAID for the COMID). */
async function latestCostSheet(pool, comId) {
  const [[row]] = await pool.query(
    `SELECT FCAID, TRANS_DATE, CP_DATE, VOYAGE_NO, VESSEL_IMO_ID, COAID, DTCVENDORID,
            ESTIMATE_TYPE, QTY_TYPE_RADIO, QUANTITY, GAS_QUANTITY, TANK_QUANTITY,
            REVENUES_FREIGHT, TOTAL_ORC_EXP_AMT, PORT_EXPENSES, BUNKER_EXPENSES, HIREAGE_NETT_AMT
     FROM freight_cost_estimete_master
     WHERE COMID = ? AND MODULEID = ?
     ORDER BY FCAID DESC
     LIMIT 1`,
    [comId, MODULE_ID],
  );
  return row || null;
}

/** PHP getLatestCostSheetIDTC + viewTCEstimationTempleteRecordsNew (highest TCOUTID for the COMID). */
async function latestTcCostSheet(pool, comId) {
  const [[row]] = await pool.query(
    `SELECT TCOUTID, VESSEL_IMO_ID, TC_NO, CP_DATE1
     FROM chartering_estimate_tc_master
     WHERE COMID = ? AND MODULEID = ?
     ORDER BY TCOUTID DESC
     LIMIT 1`,
    [comId, MODULE_ID],
  );
  return row || null;
}

/** PHP getPortNameBasedOnID: "PortName (COUNTRY_KEY)". */
async function portLabel(pool, portId) {
  if (!portId) return '';
  const [[row]] = await pool.query(
    `SELECT SUBSTRING_INDEX(PortName, '/', 1) AS PortName, COUNTRY_KEY
     FROM port_master WHERE PortId = ? LIMIT 1`,
    [portId],
  );
  return `${String(row?.PortName || '').trim()} (${row?.COUNTRY_KEY || ''})`;
}

/** sopf/options.php getAgingPayableReport l.30582-30610: request NAME plus grade / ORC / port suffix. */
async function payableCostType(pool, req, fcaId) {
  const name = req.NAME || '';
  const nameId = Number(req.NAME_ID);
  if (nameId === 2) {
    const [[grade]] = await pool.query(
      `SELECT NAME FROM bunker_grade_master
       WHERE BUNKERGRADEID = ? AND MODULEID = ? AND MCOMPANYID = ? LIMIT 1`,
      [req.GRADEID, MODULE_ID, COMPANY_ID],
    );
    return `${name} - ${grade?.NAME || ''}`;
  }
  if (nameId === 3) {
    if (!Number(req.GRADEID)) return `${name} - Brokerage Commission (%)`;
    const [orcRows] = await pool.query(
      `SELECT IDENTY_ID FROM freight_cost_estimete_slave3 WHERE FCAID = ? AND IDENTIFY = 'ORC'`,
      [fcaId],
    );
    const orc = orcRows[Number(req.GRADEID) - 1];
    if (!orc) return name;
    const [[cost]] = await pool.query(
      'SELECT NAME FROM owner_related_cost_master WHERE OWNER_RCOSTID = ? AND MODULEID = ? LIMIT 1',
      [orc.IDENTY_ID, MODULE_ID],
    );
    return `${name} - ${cost?.NAME || ''}`;
  }
  if (nameId === 5) return `${name} - ${await portLabel(pool, req.GRADEID)}`;
  return name;
}

/** BL dates live on sof_slave_1 (not freight_cost_estimete_master). */
async function blDateForComid(pool, comId) {
  if (!comId) return null;
  try {
    const [[row]] = await pool.query(
      `SELECT s1.BL_DATE
       FROM sof_master sm
       INNER JOIN sof_slave_1 s1 ON s1.SOFID = sm.SOFID
       WHERE sm.COMID = ?
         AND sm.MODULEID = ?
         AND sm.MCOMPANYID = ?
         AND s1.BL_DATE IS NOT NULL
         AND s1.BL_DATE != ''
         AND s1.BL_DATE != '0000-00-00'
       ORDER BY s1.SOF_SLAVEID ASC
       LIMIT 1`,
      [comId, MODULE_ID, COMPANY_ID],
    );
    return row?.BL_DATE || null;
  } catch {
    return null;
  }
}

async function listVcVoyages(pool, { selBType, selCOASpot, ascending = false } = {}) {
  const typeFilter = estimateTypeFilter(selBType);
  const [rows] = await pool.query(
    `SELECT c.COMID, c.MESSAGE, c.COAAID, c.STATUS,
            m.FCAID, m.VESSEL_IMO_ID, m.TRANS_DATE, m.CP_DATE, m.VOYAGE_NO, m.VOYAGE_NAME,
            m.ESTIMATE_TYPE, m.QUANTITY, m.GAS_QUANTITY, m.TANK_QUANTITY, m.QTY_TYPE_RADIO,
            m.REVENUES_FREIGHT, m.ACTUAL_PL, m.DAILY_EARNING, m.VOYAGE_EARNING,
            m.BUNKER_EXPENSES, m.PORT_EXPENSES, m.CARGO_ID,
            v.VESSEL_NAME
     FROM freight_cost_estimate_compare c
     INNER JOIN freight_cost_estimete_master m ON m.FCAID = c.FCAID
     LEFT JOIN vessel_imo_master v ON v.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     WHERE c.MODULEID = ?
       AND c.MCOMPANYID = ?
       AND c.FINAL_ID IS NOT NULL AND c.FINAL_ID != ''
       AND m.FIXED = 1
       AND c.STATUS IN (1, 2)
       ${typeFilter.sql}
       ${coaSpotClause(selCOASpot)}
     GROUP BY c.COMID
     ORDER BY c.COMID ${ascending ? 'ASC' : 'DESC'}`,
    [MODULE_ID, COMPANY_ID, ...typeFilter.params],
  );
  return rows;
}

export async function dbAccountsFilterExtras() {
  return {
    // PHP getDaysSection labels
    daySelections: [
      { id: '1', name: 'All' },
      { id: '2', name: 'less than 30 days' },
      { id: '3', name: '31-60 days' },
      { id: '4', name: '61-90 days' },
      { id: '5', name: 'above 90 days' },
    ],
    spotCoaTcOptions: [
      { id: '1', name: 'Spot' },
      { id: '2', name: 'COA' },
      { id: '3', name: 'TC' },
    ],
    amountTypes: [
      { id: '1', name: 'ETA' },
      { id: '2', name: 'ETC/D' },
    ],
    shipmentDateTypes: [
      { id: '1', name: 'BL Date' },
      { id: '2', name: 'Financial Year (CP Date)' },
    ],
  };
}

export async function dbAgingPayableReport(filters = {}, now = new Date()) {
  const pool = getPool();
  // sopf/options.php getAgingPayableReport: GROUP BY COMID without ORDER BY (ascending COMID)
  const voyages = await listVcVoyages(pool, {
    selBType: filters.selBType,
    selCOASpot: filters.selCOASpot || '1',
    ascending: true,
  });
  const range = agingDateRange(filters.selDateType, now);
  const vendor = String(filters.selVendor || '').trim();
  const coaLabel = String(filters.selCOASpot) === '2' ? 'COA' : 'Spot';
  const records = [];

  for (const voy of voyages) {
    const sheet = (await latestCostSheet(pool, voy.COMID)) || voy;
    const base = {
      coaSpot: coaLabel,
      nomId: `${voy.MESSAGE || ''}/${sheet.VOYAGE_NO || ''}`,
      vesselName: await vesselName(pool, sheet.VESSEL_IMO_ID),
      cpDate: safeDate(sheet.TRANS_DATE),
    };
    const pushRow = (id, row) => {
      const amounts = agingAmounts(row.invoiced, row.paid);
      records.push({
        id,
        ...base,
        vendor: row.vendor,
        costType: row.costType,
        paymentNo: row.paymentNo || '',
        invoiceDate: safeDate(row.invoiceDate),
        paymentDate: safeDate(row.paidDate),
        amountInvoiced: amounts.invoiced,
        amountPaid: amounts.paid,
        difference: amounts.difference,
        delayDays: agingDelayDays(row.invoiceDate, row.paidDate, now),
      });
    };

    const reqParams = [voy.COMID];
    let reqSql = `SELECT REQ_ID, VENDOR, NAME, NAME_ID, GRADEID, PAYMENT_NO, INVOICE_DATE, P_DATE, NET_AMT, P_AMT
                  FROM request_master WHERE COMID = ?`;
    if (vendor) {
      reqSql += ' AND VENDOR = ?';
      reqParams.push(vendor);
    }
    const reqDate = agingDateSql(range, 'INVOICE_DATE');
    const [reqs] = await pool.query(reqSql + reqDate.sql, [...reqParams, ...reqDate.params]);
    for (const req of reqs) {
      if (!req.VENDOR) continue; // l.30627: rows without a vendor are not listed
      pushRow(`${voy.COMID}-${req.REQ_ID}`, {
        vendor: await vendorName(pool, req.VENDOR),
        costType: await payableCostType(pool, req, sheet.FCAID),
        paymentNo: req.PAYMENT_NO,
        invoiceDate: req.INVOICE_DATE,
        paidDate: req.P_DATE,
        invoiced: req.NET_AMT,
        paid: req.P_AMT,
      });
    }

    // l.30651-30703: Daily Time Charter hire statements, vendor = latest sheet DTCVENDORID
    const dtcVendor = String(sheet.DTCVENDORID ?? '').trim();
    if (!dtcVendor || (vendor && vendor !== dtcVendor)) continue;
    const hireDate = agingDateSql(range, 'INVOICE_DATE');
    const [hires] = await pool.query(
      `SELECT INVOICEID, INVOICE_NO, INVOICE_DATE, P_DATE, FINAL_AMT, P_AMT
       FROM invoice_hire_master WHERE COMID = ?${hireDate.sql}`,
      [voy.COMID, ...hireDate.params],
    );
    const dtcName = hires.length ? await vendorName(pool, dtcVendor) : '';
    for (const hire of hires) {
      pushRow(`${voy.COMID}-hire-${hire.INVOICEID}`, {
        vendor: dtcName,
        costType: 'Daily Time Charter',
        paymentNo: hire.INVOICE_NO,
        invoiceDate: hire.INVOICE_DATE,
        paidDate: hire.P_DATE,
        invoiced: hire.FINAL_AMT,
        paid: hire.P_AMT,
      });
    }
  }

  records.forEach((row, index) => { row.srNo = index + 1; });
  return { records, recordsTotal: records.length, isMgmtUser: isMgmtUser() };
}

/** sopf/options.php getAgingReceivablesReport (id=24) l.30111-30492. */
export async function dbAgingReceivablesReport(filters = {}, now = new Date()) {
  const pool = getPool();
  const spotCoa = String(filters.selSpotCOA || filters.selCOASpot || '1');
  const range = agingDateRange(filters.selDateType, now);
  const vendor = String(filters.selVendor || '').trim();
  const selBType = String(filters.selBType || '').trim();
  const records = [];
  const pushRow = (id, base, row) => {
    const amounts = agingAmounts(row.invoiced, row.paid);
    records.push({
      id,
      ...base,
      client: row.vendor,
      invoiceType: row.invoiceType || '',
      invoiceNo: row.invoiceNo || '',
      invoiceDate: safeDate(row.invoiceDate),
      amountInvoiced: amounts.invoiced,
      amountReceived: amounts.paid,
      difference: amounts.difference,
      delayDays: agingDelayDays(row.invoiceDate, row.paidDate, now),
      openClosed: agingStatusLabel(row.status),
      ...(row.currency ? { currency: row.currency } : {}),
    });
  };
  const vendorSql = vendor ? ' AND VENDOR = ?' : '';
  const vendorParams = vendor ? [vendor] : [];

  if (spotCoa === '3') {
    const typeFilter = estimateTypeFilter(selBType);
    const [voyages] = await pool.query(
      `SELECT c.COMID, c.MESSAGE
       FROM chartering_estimate_tc_compare c
       INNER JOIN chartering_estimate_tc_master m ON m.TCOUTID = c.TCOUTID
       WHERE c.MODULEID = ? AND c.MCOMPANYID = ?
         AND c.FINAL_ID IS NOT NULL AND c.FINAL_ID != ''
         AND m.FIXED = 1 AND c.STATUS IN (1, 2)
         ${typeFilter.sql}
       GROUP BY c.COMID
       ORDER BY c.COMID DESC`,
      [MODULE_ID, COMPANY_ID, ...typeFilter.params],
    );
    for (const voy of voyages) {
      const sheet = await latestTcCostSheet(pool, voy.COMID);
      if (!sheet) continue;
      const base = {
        spotCoaTc: 'TC',
        nomId: `${voy.MESSAGE || ''}/${sheet.TC_NO || ''}`,
        vesselName: await vesselName(pool, sheet.VESSEL_IMO_ID),
        cpDate: safeDate(sheet.CP_DATE1),
      };
      const [trips] = await pool.query(
        'SELECT RANDOMID, TTL_REV_VENDOR FROM chartering_tc_estimate_slave1 WHERE TCOUTID = ?',
        [sheet.TCOUTID],
      );
      for (const trip of trips) {
        const revVendor = String(trip.TTL_REV_VENDOR ?? '').trim();
        // l.30202-30254: hire invoices belong to the trip's revenue vendor
        if (revVendor && (!vendor || vendor === revVendor)) {
          const hireDate = agingDateSql(range, 'INVOICE_DATE');
          const [hires] = await pool.query(
            `SELECT INVOICEID, INVOICE_NO, INVOICE_DATE, P_DATE, FINAL_AMOUNT, P_AMT, STATUS
             FROM invoice_tchire_master WHERE COMID = ? AND RANDOMID = ?${hireDate.sql}`,
            [voy.COMID, trip.RANDOMID, ...hireDate.params],
          );
          const revName = hires.length ? await vendorName(pool, revVendor) : '';
          for (const inv of hires) {
            pushRow(`tc-${voy.COMID}-${inv.INVOICEID}`, base, {
              vendor: revName,
              invoiceType: 'Hire Invoice',
              invoiceNo: inv.INVOICE_NO,
              invoiceDate: inv.INVOICE_DATE,
              paidDate: inv.P_DATE,
              invoiced: inv.FINAL_AMOUNT,
              paid: inv.P_AMT,
              status: inv.STATUS,
            });
          }
        }
        // l.30257-30307: other TC invoices (INV_IDENTITY + SHORT_DESC)
        const otherDate = agingDateSql(range, 'INVOICE_DATE');
        const [others] = await pool.query(
          `SELECT INVOICEID, VENDOR, INV_IDENTITY, SHORT_DESC, INVOICE_NO, INVOICE_DATE, P_DATE,
                  FINAL_AMOUNT, P_AMT, STATUS
           FROM invoice_tcother_master
           WHERE COMID = ? AND RANDOMID = ?${vendorSql}${otherDate.sql}`,
          [voy.COMID, trip.RANDOMID, ...vendorParams, ...otherDate.params],
        );
        for (const inv of others) {
          if (!inv.VENDOR) continue;
          pushRow(`tco-${voy.COMID}-${inv.INVOICEID}`, base, {
            vendor: await vendorName(pool, inv.VENDOR),
            invoiceType: `${inv.INV_IDENTITY || ''} ${inv.SHORT_DESC || ''}`.trim(),
            invoiceNo: inv.INVOICE_NO,
            invoiceDate: inv.INVOICE_DATE,
            paidDate: inv.P_DATE,
            invoiced: inv.FINAL_AMOUNT,
            paid: inv.P_AMT,
            status: inv.STATUS,
          });
        }
      }
    }
  } else {
    const voyages = await listVcVoyages(pool, { selBType, selCOASpot: spotCoa });
    const label = spotCoa === '2' ? 'COA' : 'Spot';
    for (const voy of voyages) {
      const sheet = (await latestCostSheet(pool, voy.COMID)) || voy;
      const base = {
        spotCoaTc: label,
        nomId: `${voy.MESSAGE || ''}/${sheet.VOYAGE_NO || ''}`,
        vesselName: await vesselName(pool, sheet.VESSEL_IMO_ID),
        cpDate: safeDate(sheet.TRANS_DATE),
      };
      // l.30327-30430: other invoices (P_TYPE) then freight invoices ("Final Nett Freight")
      const sources = [
        { table: 'other_invoice_master', prefix: 'oi', type: (inv) => inv.P_TYPE },
        { table: 'freight_invoice_master', prefix: 'fi', type: () => 'Final Nett Freight' },
      ];
      for (const source of sources) {
        const dateSql = agingDateSql(range, 'DATE');
        const [invoices] = await pool.query(
          `SELECT INVOICEID, VENDOR, P_TYPE, MESSAGE, DATE, NET_PAYABLE, P_AMT, P_DATE, STATUS
           FROM ${source.table} WHERE COMID = ?${vendorSql}${dateSql.sql}`,
          [voy.COMID, ...vendorParams, ...dateSql.params],
        );
        for (const inv of invoices) {
          if (!inv.VENDOR) continue;
          pushRow(`${source.prefix}-${voy.COMID}-${inv.INVOICEID}`, base, {
            vendor: await vendorName(pool, inv.VENDOR),
            invoiceType: source.type(inv),
            invoiceNo: inv.MESSAGE,
            invoiceDate: inv.DATE,
            paidDate: inv.P_DATE,
            invoiced: inv.NET_PAYABLE,
            paid: inv.P_AMT,
            status: inv.STATUS,
          });
        }
      }
    }
  }

  // l.30435-30487: Generic Finances invoices for the selected contract / business type (USD)
  const genericDate = agingDateSql(range, 'DATE');
  const genericParams = [spotCoa];
  let genericSql = `SELECT INVOICEID, VENDOR, AMOUNT_DESC, INVOICE_NO, INVOICE_DATE, NET_PAYABLE, P_AMT, P_DATE, STATUS
                    FROM generic_invoice_master WHERE CONTRACT_TYPE = ?`;
  if (selBType) {
    genericSql += ' AND BUSINESSTYPEID = ?';
    genericParams.push(selBType);
  }
  const [generics] = await pool.query(
    genericSql + vendorSql + genericDate.sql,
    [...genericParams, ...vendorParams, ...genericDate.params],
  );
  const genericLabel = { 1: 'SPOT', 2: 'COA', 3: 'TC', 4: 'POOL' }[spotCoa] || '';
  for (const inv of generics) {
    if (!inv.VENDOR) continue;
    pushRow(`gf-${inv.INVOICEID}`, {
      spotCoaTc: genericLabel,
      nomId: 'Generic Finances',
      vesselName: '',
      cpDate: '',
    }, {
      vendor: await vendorName(pool, inv.VENDOR),
      invoiceType: inv.AMOUNT_DESC,
      invoiceNo: inv.INVOICE_NO,
      invoiceDate: inv.INVOICE_DATE,
      paidDate: inv.P_DATE,
      invoiced: inv.NET_PAYABLE,
      paid: inv.P_AMT,
      status: inv.STATUS,
      currency: 'USD',
    });
  }

  records.forEach((row, index) => { row.srNo = index + 1; });
  return { records, recordsTotal: records.length, isMgmtUser: isMgmtUser() };
}

export async function dbPayableReceivablesReport(filters = {}) {
  const pool = getPool();
  const vendor = String(filters.selVendor || '').trim();
  if (!vendor) {
    const error = new Error('Please select Vendor/Client.');
    error.status = 400;
    throw error;
  }
  const spotCoa = String(filters.selSpotCOA || filters.selCOASpot || '1');
  const voyageFilter = String(filters.selVoyageNo || '')
    .split(',')
    .map((x) => x.trim())
    .filter((x) => x && x !== 'null');

  const records = [];
  let srNo = 0;
  const clientLabel = await vendorName(pool, vendor);

  if (spotCoa === '3') {
    const [voyages] = await pool.query(
      `SELECT c.COMID, c.MESSAGE, m.TC_NO AS VOYAGE_NO, v.VESSEL_NAME
       FROM chartering_estimate_tc_compare c
       INNER JOIN chartering_estimate_tc_master m ON m.TCOUTID = c.TCOUTID
       LEFT JOIN vessel_imo_master v ON v.VESSEL_IMO_ID = m.VESSEL_IMO_ID
       WHERE c.MODULEID = ? AND c.MCOMPANYID = ?
         AND c.FINAL_ID IS NOT NULL AND c.FINAL_ID != ''
         AND m.FIXED = 1 AND c.STATUS IN (1, 2)
       GROUP BY c.COMID
       ORDER BY c.COMID DESC`,
      [MODULE_ID, COMPANY_ID],
    );
    const list = voyageFilter.length
      ? voyages.filter((v) => voyageFilter.includes(String(v.COMID)))
      : voyages;
    for (const voy of list) {
      const [[recv]] = await pool.query(
        `SELECT COALESCE(SUM(COALESCE(NET_PAYABLE_TAX, 0)), 0) AS invoiced,
                COALESCE(SUM(COALESCE(P_AMT, 0)), 0) AS received
         FROM invoice_tchire_master WHERE COMID = ?`,
        [voy.COMID],
      ).catch(() => [[{ invoiced: 0, received: 0 }]]);
      const [[pay]] = await pool.query(
        `SELECT COALESCE(SUM(COALESCE(NET_AMT, 0)), 0) AS advice,
                COALESCE(SUM(COALESCE(P_AMT, 0)), 0) AS paid
         FROM request_mastertc WHERE COMID = ? AND VENDOR = ?`,
        [voy.COMID, vendor],
      ).catch(() => [[{ advice: 0, paid: 0 }]]);
      const invoiced = Number(recv?.invoiced) || 0;
      const received = Number(recv?.received) || 0;
      const advice = Number(pay?.advice) || 0;
      const paid = Number(pay?.paid) || 0;
      if (!invoiced && !received && !advice && !paid) continue;
      srNo += 1;
      records.push({
        id: voy.COMID,
        srNo,
        client: clientLabel,
        spotCoaTc: 'TC',
        nomId: `${voy.MESSAGE || ''}/${voy.VOYAGE_NO || ''}`,
        vesselName: voy.VESSEL_NAME || '',
        amountInvoiced: invoiced.toFixed(2),
        amountReceived: received.toFixed(2),
        recvDifference: (invoiced - received).toFixed(2),
        paymentAdvice: advice.toFixed(2),
        amountPaid: paid.toFixed(2),
        payDifference: (advice - paid).toFixed(2),
      });
    }
  } else {
    const voyages = await listVcVoyages(pool, {
      selBType: filters.selBType,
      selCOASpot: spotCoa,
    });
    const list = voyageFilter.length
      ? voyages.filter((v) => voyageFilter.includes(String(v.COMID)))
      : voyages;

    for (const voy of list) {
      const [[recv]] = await pool.query(
        `SELECT COALESCE(SUM(COALESCE(NET_PAYABLE_TAX, NET_AMOUNT)), 0) AS invoiced,
                COALESCE(SUM(COALESCE(P_AMT, 0)), 0) AS received
         FROM freight_invoice_master
         WHERE COMID = ? AND VENDOR = ?`,
        [voy.COMID, vendor],
      );
      const [[pay]] = await pool.query(
        `SELECT COALESCE(SUM(COALESCE(NET_AMT, 0)), 0) AS advice,
                COALESCE(SUM(COALESCE(P_AMT, 0)), 0) AS paid
         FROM request_master
         WHERE COMID = ? AND VENDOR = ?`,
        [voy.COMID, vendor],
      );
      const invoiced = Number(recv?.invoiced) || 0;
      const received = Number(recv?.received) || 0;
      const advice = Number(pay?.advice) || 0;
      const paid = Number(pay?.paid) || 0;
      if (!invoiced && !received && !advice && !paid) continue;
      srNo += 1;
      records.push({
        id: voy.COMID,
        srNo,
        client: clientLabel,
        spotCoaTc: String(spotCoa) === '2' ? 'COA' : 'Spot',
        nomId: `${voy.MESSAGE || ''}/${voy.VOYAGE_NO || ''}`,
        vesselName: voy.VESSEL_NAME || '',
        amountInvoiced: invoiced.toFixed(2),
        amountReceived: received.toFixed(2),
        recvDifference: (invoiced - received).toFixed(2),
        paymentAdvice: advice.toFixed(2),
        amountPaid: paid.toFixed(2),
        payDifference: (advice - paid).toFixed(2),
      });
    }
  }

  return { records, recordsTotal: records.length, isMgmtUser: isMgmtUser() };
}

export async function dbProfitabilityReport(filters = {}) {
  const pool = getPool();
  const from = parsePeriodDate(filters.dateFrom);
  const to = parsePeriodDate(filters.dateTo);
  const fromMs = from ? Date.parse(`${from}T00:00:00`) : null;
  const toMs = to ? Date.parse(`${to}T23:59:59`) : null;
  const voyages = await listVcVoyages(pool, {
    selBType: filters.selBType,
    selCOASpot: filters.selCOASpot || '1',
  });
  const coaLabel = String(filters.selCOASpot) === '2' ? 'COA' : 'Spot';
  const records = [];
  let srNo = 0;
  for (const voy of voyages) {
    // sopf/options.php getProfitabilityReport: every figure comes from the latest cost sheet
    const sheet = (await latestCostSheet(pool, voy.COMID)) || voy;
    const cpMs = legacyTimestamp(sheet.CP_DATE); // l.31257 filters on getFun112() = CP_DATE
    if (fromMs != null && (cpMs == null || cpMs < fromMs)) continue;
    if (toMs != null && (cpMs == null || cpMs > toMs)) continue;

    let qty = 0;
    if (Number(sheet.ESTIMATE_TYPE) === 1) qty = Number(sheet.GAS_QUANTITY) || 0;
    else if (Number(sheet.ESTIMATE_TYPE) === 2) qty = Number(sheet.TANK_QUANTITY) || 0;
    else if (Number(sheet.QTY_TYPE_RADIO) === 1) qty = Number(sheet.QUANTITY) || 0;
    else {
      const [[sum]] = await pool.query(
        'SELECT SUM(QUANTITY) AS sum FROM freight_cost_estimete_slave7 WHERE FCAID = ?',
        [sheet.FCAID],
      );
      qty = Number(sum?.sum) || 0;
    }

    const [[ddc]] = await pool.query(
      `SELECT SUM(DDCDP_NETCOST) AS DDCDP_NETCOST, SUM(DDCLP_NETCOST) AS DDCLP_NETCOST
       FROM freight_cost_estimete_slave1 WHERE FCAID = ?`,
      [sheet.FCAID],
    );
    const { earnings, expense, net } = profitabilityAmounts(sheet, ddc);
    srNo += 1;
    records.push({
      id: voy.COMID,
      srNo,
      nomId: voy.MESSAGE || '',
      vesselName: await vesselName(pool, sheet.VESSEL_IMO_ID),
      coaSpotVoyage: `${coaLabel}/${sheet.VOYAGE_NO || ''}`,
      cpDate: safeDate(sheet.TRANS_DATE),
      status: Number(voy.STATUS) === 1 ? 'In Ops' : 'Post Ops',
      totalQty: qty || '',
      earnings: earnings.toFixed(2),
      expense: expense.toFixed(2),
      netEarnings: net.toFixed(2),
    });
  }
  return { records, recordsTotal: records.length, isMgmtUser: isMgmtUser() };
}

export async function dbProjectedCashFlowReport(filters = {}) {
  const pool = getPool();
  const from = parsePeriodDate(filters.dateFrom);
  const to = parsePeriodDate(filters.dateTo);
  const days = Number(filters.txtDays) || 0;
  const typeFilter = estimateTypeFilter(filters.selBType);

  const params = [MODULE_ID, COMPANY_ID, ...typeFilter.params];
  let dateSql = '';
  if (from && to) {
    // Project due date ≈ invoice/cp date + days
    dateSql = ` AND DATE_ADD(COALESCE(r.INVOICE_DATE, m.TRANS_DATE), INTERVAL ? DAY) BETWEEN ? AND ? `;
    params.push(days, from, to);
  }

  const [rows] = await pool.query(
    `SELECT r.REQ_ID, r.COMID, r.TTL_OUTSTANDINGS, r.BAL_OUTSTANDINGS, r.REQ_TO_PAY, r.P_AMT,
            r.INVOICE_DATE, c.MESSAGE, m.TRANS_DATE, m.CARGO_ID, v.VESSEL_NAME,
            (SELECT MATERIAL_TYPE FROM cargo_master cm WHERE cm.MATERIALID = m.CARGO_ID LIMIT 1) AS cargoName
     FROM request_master r
     INNER JOIN freight_cost_estimate_compare c ON c.COMID = r.COMID
     INNER JOIN freight_cost_estimete_master m ON m.FCAID = c.FCAID
     LEFT JOIN vessel_imo_master v ON v.VESSEL_IMO_ID = m.VESSEL_IMO_ID
     WHERE c.MODULEID = ?
       AND c.MCOMPANYID = ?
       AND c.FINAL_ID IS NOT NULL AND c.FINAL_ID != ''
       AND m.FIXED = 1
       ${typeFilter.sql}
       ${dateSql}
     GROUP BY r.REQ_ID
     ORDER BY r.INVOICE_DATE DESC
     LIMIT 2000`,
    params,
  );

  const records = rows.map((row, index) => {
    const outstanding = Number(row.TTL_OUTSTANDINGS || row.BAL_OUTSTANDINGS) || 0;
    const payments = Number(row.P_AMT) || 0;
    const baseDate = row.INVOICE_DATE || row.TRANS_DATE;
    let dueDate = '';
    if (baseDate) {
      const d = new Date(baseDate);
      d.setDate(d.getDate() + days);
      dueDate = safeDate(d);
    }
    return {
      id: row.REQ_ID,
      srNo: index + 1,
      nomId: row.MESSAGE || '',
      materialName: row.cargoName || '',
      vesselName: row.VESSEL_NAME || '',
      totalOutstanding: outstanding ? outstanding.toFixed(2) : '',
      payments: payments ? payments.toFixed(2) : '',
      balanceOutstanding: (outstanding - payments).toFixed(2),
      lpDate: safeDate(baseDate),
      dueDate,
    };
  });

  return { records, recordsTotal: records.length, isMgmtUser: isMgmtUser() };
}

export async function dbShipmentRegisterReport(filters = {}) {
  const pool = getPool();
  const from = parsePeriodDate(filters.dateFrom);
  const to = parsePeriodDate(filters.dateTo);
  const dateType = String(filters.selDateType || '2');
  const owner = await companyName(pool);
  const voyages = await listVcVoyages(pool, { selBType: filters.selBType });
  const fromMs = from ? Date.parse(`${from}T00:00:00`) : null;
  const toMs = to ? Date.parse(`${to}T23:59:59`) : null;

  const records = [];
  for (const voy of voyages) {
    const blDate = await blDateForComid(pool, voy.COMID);
    const dateValue = dateType === '1' ? blDate : voy.TRANS_DATE;
    const ms = dateValue ? new Date(dateValue).getTime() : null;
    if (fromMs != null && (ms == null || ms < fromMs)) continue;
    if (toMs != null && (ms == null || ms > toMs)) continue;

    let qty = Number(voy.QUANTITY || voy.TANK_QUANTITY || voy.GAS_QUANTITY) || 0;
    if (!qty && Number(voy.QTY_TYPE_RADIO) !== 1) {
      const [[sum]] = await pool.query(
        'SELECT SUM(QUANTITY) AS sum FROM freight_cost_estimete_slave7 WHERE FCAID = ?',
        [voy.FCAID],
      );
      qty = Number(sum?.sum) || 0;
    }

    let fromPort = '';
    let toPort = '';
    try {
      const [ports] = await pool.query(
        `SELECT
           (SELECT PortName FROM port_master WHERE PortId = s.FROM_PORT LIMIT 1) AS fp,
           (SELECT PortName FROM port_master WHERE PortId = s.TO_PORT LIMIT 1) AS tp
         FROM freight_cost_estimete_slave1 s WHERE s.FCAID = ? LIMIT 1`,
        [voy.FCAID],
      );
      fromPort = String(ports[0]?.fp || '').split(' / ')[0];
      toPort = String(ports[0]?.tp || '').split(' / ')[0];
    } catch {
      fromPort = '';
      toPort = '';
    }

    let broker = '';
    try {
      const [brokers] = await pool.query(
        `SELECT v.NAME AS name
         FROM freight_cost_estimete_slave4 s
         LEFT JOIN vendor_master v ON v.CODE = s.VENDORID
         WHERE s.FCAID = ?`,
        [voy.FCAID],
      );
      broker = brokers.map((b) => b.name).filter(Boolean).join(', ');
    } catch {
      broker = '';
    }

    let cargo = '';
    if (voy.CARGO_ID) {
      const [[c]] = await pool.query(
        'SELECT MATERIAL_TYPE FROM cargo_master WHERE MATERIALID = ? LIMIT 1',
        [String(voy.CARGO_ID).split(',')[0]],
      );
      cargo = c?.MATERIAL_TYPE || '';
    }

    const earnings = Number(voy.REVENUES_FREIGHT || voy.VOYAGE_EARNING) || 0;
    const bunker = Number(voy.BUNKER_EXPENSES) || 0;
    const portExp = Number(voy.PORT_EXPENSES) || 0;
    records.push({
      id: voy.COMID,
      nomId: voy.MESSAGE || '',
      vesselName: voy.VESSEL_NAME || '',
      cpDate: safeDate(voy.TRANS_DATE),
      owner,
      broker,
      materialDesc: cargo,
      lastUpdatedFreight: earnings ? earnings.toFixed(2) : '',
      fromPort,
      toPort,
      blDate: safeDate(blDate),
      qty: qty || '',
      operationalExpenses: '',
      portExpenses: portExp ? portExp.toFixed(2) : '',
      bunkerExpenses: bunker ? bunker.toFixed(2) : '',
      voyageEarnings: earnings ? earnings.toFixed(2) : '',
      dailyEarnings: voy.DAILY_EARNING ?? '',
      voyageEarningsDem: earnings ? earnings.toFixed(2) : '',
      nettDailyProfit: voy.DAILY_EARNING ?? '',
      pl: voy.ACTUAL_PL ?? '',
    });
  }

  return { records, recordsTotal: records.length, isMgmtUser: isMgmtUser() };
}

export async function dbPaymentActionedReport(filters = {}) {
  const pool = getPool();
  const from = parsePeriodDate(filters.dateFrom);
  const to = parsePeriodDate(filters.dateTo);
  const typeFilter = estimateTypeFilter(filters.selBType);
  const records = [];

  const sources = [
    {
      sql: `SELECT r.REQ_ID AS id, r.COMID, r.P_DATE, r.P_AMT AS amount, r.VENDOR, r.NAME AS paymentType,
                   m.VOYAGE_NO, v.VESSEL_NAME
            FROM request_master r
            INNER JOIN freight_cost_estimate_compare c ON c.COMID = r.COMID
            INNER JOIN freight_cost_estimete_master m ON m.FCAID = c.FCAID
            LEFT JOIN vessel_imo_master v ON v.VESSEL_IMO_ID = m.VESSEL_IMO_ID
            WHERE c.MODULEID = ? AND c.MCOMPANYID = ?
              AND r.P_DATE BETWEEN ? AND ?
              AND r.P_AMT IS NOT NULL AND r.P_AMT != 0
              ${typeFilter.sql}
            GROUP BY r.REQ_ID`,
      params: [MODULE_ID, COMPANY_ID, from, to, ...typeFilter.params],
      label: (row) => row.paymentType || 'Payment Request',
    },
    {
      sql: `SELECT r.REQ_ID AS id, r.COMID, r.P_DATE, r.P_AMT AS amount, r.VENDOR, r.NAME AS paymentType,
                   m.TC_NO AS VOYAGE_NO, v.VESSEL_NAME
            FROM request_mastertc r
            INNER JOIN chartering_estimate_tc_compare c ON c.COMID = r.COMID
            INNER JOIN chartering_estimate_tc_master m ON m.TCOUTID = c.TCOUTID
            LEFT JOIN vessel_imo_master v ON v.VESSEL_IMO_ID = m.VESSEL_IMO_ID
            WHERE c.MODULEID = ? AND c.MCOMPANYID = ?
              AND r.P_DATE BETWEEN ? AND ?
              AND r.P_AMT IS NOT NULL AND r.P_AMT != 0
            GROUP BY r.REQ_ID`,
      params: [MODULE_ID, COMPANY_ID, from, to],
      label: (row) => row.paymentType || 'TC Payment Request',
    },
    {
      sql: `SELECT i.INVOICEID AS id, i.COMID, i.P_DATE, i.P_AMT AS amount, i.SHIP_OWNER AS VENDOR,
                   'Hire Statement' AS paymentType, m.VOYAGE_NO, v.VESSEL_NAME
            FROM invoice_hire_master i
            INNER JOIN freight_cost_estimate_compare c ON c.COMID = i.COMID
            INNER JOIN freight_cost_estimete_master m ON m.FCAID = c.FCAID
            LEFT JOIN vessel_imo_master v ON v.VESSEL_IMO_ID = m.VESSEL_IMO_ID
            WHERE c.MODULEID = ? AND c.MCOMPANYID = ?
              AND i.P_DATE BETWEEN ? AND ?
              AND i.P_AMT IS NOT NULL AND i.P_AMT != 0
              ${typeFilter.sql}
            GROUP BY i.INVOICEID`,
      params: [MODULE_ID, COMPANY_ID, from, to, ...typeFilter.params],
      label: () => 'Hire Statement',
    },
    {
      sql: `SELECT i.INVOICEID AS id, i.COMID, i.P_DATE, i.P_AMT AS amount, i.SHIP_OWNER AS VENDOR,
                   'TC Hire Statement' AS paymentType, m.TC_NO AS VOYAGE_NO, v.VESSEL_NAME
            FROM invoice_hiretc_master i
            INNER JOIN chartering_estimate_tc_compare c ON c.COMID = i.COMID
            INNER JOIN chartering_estimate_tc_master m ON m.TCOUTID = c.TCOUTID
            LEFT JOIN vessel_imo_master v ON v.VESSEL_IMO_ID = m.VESSEL_IMO_ID
            WHERE c.MODULEID = ? AND c.MCOMPANYID = ?
              AND i.P_DATE BETWEEN ? AND ?
              AND i.P_AMT IS NOT NULL AND i.P_AMT != 0
            GROUP BY i.INVOICEID`,
      params: [MODULE_ID, COMPANY_ID, from, to],
      label: () => 'TC Hire Statement',
    },
  ];

  for (const source of sources) {
    try {
      const [rows] = await pool.query(source.sql, source.params);
      for (const row of rows) {
        records.push({
          id: `${source.label(row)}-${row.id}`,
          voyageNo: row.VOYAGE_NO || '',
          vesselName: row.VESSEL_NAME || '',
          vendorName: await vendorName(pool, row.VENDOR),
          paymentType: source.label(row),
          paymentDate: safeDate(row.P_DATE),
          amount: row.amount != null ? Number(row.amount).toFixed(2) : '',
        });
      }
    } catch {
      // skip missing tables
    }
  }

  records.sort((a, b) => String(b.paymentDate).localeCompare(String(a.paymentDate)));
  records.forEach((row, index) => {
    row.srNo = index + 1;
  });

  return { records, recordsTotal: records.length, isMgmtUser: isMgmtUser() };
}
