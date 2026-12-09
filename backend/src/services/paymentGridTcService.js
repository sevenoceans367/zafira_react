import { isDbConfigured } from '../config.js';
import { buildTcPaymentGridSections, dbGetPaymentGridTc } from './paymentGridTcDb.js';

const MOCK_COMID = '1001';

const MOCK_TRIP = {
  s1: {
    TC_SLAVE1ID: 101,
    RANDOMID: 9001,
    TTL_REV_VENDOR: 'CH001',
    NET_HIRE_AMT: '148125.00',
    ADD_COMM_VENDOR: 'BR001',
    ADD_COMM_EST: '1.25',
    ADD_COMM_CAL_EST: '1875.00',
    BROKER_COMM_VENDOR: '',
    BROKER_COMM_EST: '0.00',
    BROKER_COMM_CAL_EST: '0.00',
    TC_FINAL_HIERAGE_VENDOR: 'OWN1',
    TC_FINAL_HIERAGE: '120000.00',
    UTILISATION_DAY_EST: '30',
  },
  ownerBrokers: [],
  otherIncome: [],
  otherExpense: [],
};

function mockGrid() {
  return {
    comId: MOCK_COMID,
    voyageNo: '25001',
    tcNo: '25001',
    vesselName: 'ATLANTIC STAR',
    contractType: 'TC Out',
    fixtureTypeId: '',
    costSheetId: '',
    ...buildTcPaymentGridSections({
      trips: [MOCK_TRIP],
      vendorNames: new Map([
        ['CH001', 'Ocean Charterers'],
        ['BR001', 'Broker Co'],
        ['OWN1', 'Ocean Owners'],
      ]),
      paid: {
        hireIncome: { totalPaid: '150000', lastPaidDate: '15-01-2026' },
        addComm: { totalPaid: '1875', lastPaidDate: '16-01-2026' },
      },
      authorities: { canHireInvoice: true, canHireStatement: true },
    }),
  };
}

export async function getPaymentGridTc(comId, options = {}) {
  if (isDbConfigured()) return dbGetPaymentGridTc(comId, options);
  if (String(comId) !== MOCK_COMID) {
    const error = new Error('TC nomination not found.');
    error.status = 404;
    throw error;
  }
  return mockGrid();
}
