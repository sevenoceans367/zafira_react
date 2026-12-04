import { isDbConfigured } from '../config.js';
import { buildTcSoaReport, dbGetTcSoaReport } from './tcSoaReportDb.js';

const MOCK_COMID = '1001';

function mockReport() {
  return {
    comId: MOCK_COMID,
    voyageNo: '25001',
    vesselName: 'ATLANTIC STAR',
    contractType: 'TC Out',
    costSheetId: '',
    cpDate: '15-01-2026',
    currency: 'USD',
    title: 'CONSOLIDATED STATEMENT OF ACCOUNTS - TC',
    ...buildTcSoaReport({
      trips: [{
        s1: {
          TC_SLAVE1ID: 101,
          RANDOMID: 9001,
          DAILY_GROSS_HIRE_EST: '5000.00',
          UTILISATION_DAY_EST: '30',
          NETT_HIRE_EST: '148125.00',
          ADD_COMM_EST: '1.25',
          ADD_COMM_CAL_EST: '1875.00',
          BROKER_COMM_EST: '0.00',
          BROKER_COMM_CAL_EST: '0.00',
          NET_HIRE_AMT: '148125.00',
          TC_FINAL_HIERAGE: '120000.00',
        },
        tcInRows: [{
          TC_RATE: '4000.00', TD_DAYS: '30', HIERAGE: '120000.00', ADD_COMM: '0', ADD_COMM_AMT: '0',
        }],
        otherIncome: [],
        operationalCosts: [],
      }],
      hireInvoices: [{ RANDOMID: 9001, NET_PAYABLE_TAX: '148125.00', P_AMT: '100000.00' }],
    }),
  };
}

export async function getTcSoaReport(comId) {
  if (isDbConfigured()) return dbGetTcSoaReport(comId);
  if (String(comId) !== MOCK_COMID) {
    const error = new Error('TC estimate not found for this nomination.');
    error.status = 404;
    throw error;
  }
  return mockReport();
}
