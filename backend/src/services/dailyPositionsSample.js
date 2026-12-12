import { isMgmtUser } from '../config.js';

/**
 * Sample vessels for the Daily Positions report and the Live Map Daily Positions popup.
 *
 * The live report (reportsOperationsDb.js dbDailyPositionReport) follows Legacy and lists a voyage
 * only once it has a spot checklist. v5 cannot save a spot checklist yet, so the live report is
 * empty. Until it can, DAILY_POSITIONS_SAMPLE_DATA (on unless set to 0 / false / off / no) serves
 * these 14 sample vessels instead. Set DAILY_POSITIONS_SAMPLE_DATA=0 to show live data.
 */
const SAMPLE_ROWS = [
  { status: 'load-towards', biz: 'Tanker', contractType: 'spot', vessel: 'BALTIC', id: '26-017/Baltic3', masterContract: 'COA-088-2026', operator: 'Oreanna Acosta A.', charterer: 'Rubis Energie SAS', shipper: 'Bagadiya Brothers Pvt Ltd', owner: 'Cosmoship Management SA', port: 'Odessa (UKR)', eta: '21-Sep-2026 06:00', cargo: 'Palm Fatty Acid Distillate (PFAD)', qtyMt: 10200, laycan: '21-Sep/23-Sep-2026', agent: 'ACF Trade SA', broker: 'Scorpio Kamsarmax Pool Ltd', demRate: 12500, disPorts: 'Fos (FRA)', remarks: 'NOR tendered on arrival' },
  { status: 'load-towards', biz: 'Tanker', contractType: 'period', vessel: 'STELLAR HORIZON', id: 'PERIOD-2026-04', operator: 'Oreanna Acosta A.', charterer: 'Trident Energy Marine', shipper: '—', owner: 'Solstice Tanker Owners', port: 'Fujairah (UAE)', eta: '23-Sep-2026 11:00', cargo: 'Crude Oil (period employment)', qtyMt: 75000, laycan: '23-Sep/24-Sep-2026', agent: 'Gulf Agency Company', broker: 'Poten & Partners', demRate: 0, disPorts: '—', remarks: 'On-subs period fixture' },
  { status: 'load-towards', biz: 'Dry Cargo', contractType: 'coa', vessel: 'NORD PIONEER', id: 'COA-088-2026-L2', operator: 'Ayrton Senna', charterer: 'Continental Grain Traders', shipper: 'Meridian Agri Exports', owner: 'Atlas Bulk Owners', port: 'Paranagua (BRA)', eta: '24-Sep-2026 14:00', cargo: 'Soybean Meal', qtyMt: 55000, laycan: '24-Sep/26-Sep-2026', agent: 'Inchcape Shipping Services', broker: 'Braemar ACM', demRate: 18000, disPorts: 'Qingdao (CHN)', remarks: '—' },
  { status: 'load-towards', biz: 'Gas', contractType: 'tc', vessel: 'GAS PIONEER', id: 'TC-3311', operator: 'Harvey Specter', charterer: 'Helios Gas Chartering', shipper: '—', owner: 'Neptune Gas Carriers', port: 'Ras Laffan (QAT)', eta: '22-Sep-2026 09:30', cargo: 'LPG', qtyMt: 22000, laycan: '22-Sep/23-Sep-2026', agent: 'Qatar Shipping Agency', broker: 'SSY Gas Desk', demRate: 9500, disPorts: 'Chiba (JPN)', remarks: 'Awaiting berth confirmation' },
  { status: 'load-at', biz: 'Tanker', contractType: 'spot', vessel: 'BALTIC', id: '26-023/Baltic2', operator: 'Oreanna Acosta A.', charterer: 'Soreidom, Le Robert (Martinique)', shipper: 'Bagadiya Brothers Pvt Ltd', owner: 'Thenamaris Ships Management Ltd', port: 'Odessa (UKR)', eta: '16-Sep-2026 (ARRVD)', cargo: 'RBD Palm Oil', qtyMt: 10200, laycan: '19-Sep/20-Sep-2026', agent: 'Ikaros Shipping and Brokerage Co.', broker: 'Aberdeen Intertrade Co.', demRate: 0, disPorts: 'Fos (FRA)', remarks: '—' },
  { status: 'load-at', biz: 'Dry Cargo', contractType: 'coa', vessel: 'CORAL ISLAND', id: 'COA-091-2026-L5', operator: 'Donna Paulsen', charterer: 'Zafira Grain Trading', shipper: 'Global Agri Commodities', owner: 'Blue Horizon Bulkers', port: 'Santos (BRA)', eta: '17-Sep-2026 (ARRVD)', cargo: 'Soybean', qtyMt: 62000, laycan: '17-Sep/19-Sep-2026', agent: 'Wilhelmsen Port Services', broker: 'Clarksons Platou', demRate: 15000, disPorts: 'Rizhao (CHN)', remarks: '—' },
  { status: 'load-at', biz: 'Gas', contractType: 'tc', vessel: 'POLAR MIST', id: 'TC-3298', operator: 'Mike Ross', charterer: 'Trident Gas Chartering', shipper: '—', owner: 'Solaris Gas Owners', port: 'Ain Sukhna (EGY)', eta: '16-Sep-2026 (ARRVD)', cargo: 'LNG', qtyMt: 45000, laycan: '16-Sep/18-Sep-2026', agent: 'Suez Canal Shipping Agency', broker: 'Fearnleys', demRate: 21000, disPorts: 'Rotterdam (NLD)', remarks: '—' },
  { status: 'disch-towards', biz: 'Tanker', contractType: 'spot', vessel: 'GISELE', id: '26-006/777', operator: 'Oreanna Acosta A.', charterer: 'Rubis - Total - BP', shipper: 'Bagadiya Brothers Pvt Ltd', owner: 'Med Net Shipping Trading Inc', port: 'Oslo (NOR)', eta: '19-Sep-2026 15:00', cargo: 'Butane', qtyMt: 70000, laycan: '23-Sep/23-Sep-2026', agent: 'Arabian Gulf Shipping Company', broker: 'Akasaka Maritime Inc', demRate: 0, disPorts: 'Oslo (NOR)', remarks: '—' },
  { status: 'disch-towards', biz: 'Dry Cargo', contractType: 'coa', vessel: 'SILVER HORIZON', id: 'COA-072-2026-D9', operator: 'Cameron Dennis', charterer: 'Orient Bulk Traders', shipper: 'Prairie Grain Exports', owner: 'Trident Shipowning Ltd', port: 'Ningbo (CHN)', eta: '25-Sep-2026 08:00', cargo: 'Wheat', qtyMt: 58000, laycan: '25-Sep/27-Sep-2026', agent: 'Sinotrans Shipping', broker: 'SSY Dry', demRate: 16500, disPorts: 'Ningbo (CHN)', remarks: '—' },
  { status: 'disch-towards', biz: 'Gas', contractType: 'tc', vessel: 'ARCTIC FLAME', id: 'TC-3345', operator: 'Daniel Hardman', charterer: 'BlueWave Gas Trading', shipper: '—', owner: 'Continental Marine Owners', port: 'Yosu (KOR)', eta: '20-Sep-2026 20:00', cargo: 'LPG', qtyMt: 19500, laycan: '20-Sep/21-Sep-2026', agent: 'Korea Marine Agency', broker: 'Poten & Partners', demRate: 11000, disPorts: 'Yosu (KOR)', remarks: 'Subject to berth availability' },
  { status: 'disch-at', biz: 'Tanker', contractType: 'spot', vessel: 'NORDIC', id: '26-018/Nor3', operator: 'Oreanna Acosta A.', charterer: 'CSSA Chartering and Shipping Services SA', shipper: 'Sideris Shipping S.A.', owner: 'Star Alta LLC', port: 'Marseille (FRA)', eta: '18-Sep-2026 (ARRVD)', cargo: 'RBD Palm Olein', qtyMt: 10500, laycan: '19-Sep/19-Sep-2026', agent: 'Inchcape Shipping Services (Japan) Ltd', broker: 'Marinero S.A.', demRate: 0, disPorts: 'Marseille (FRA)', remarks: '—' },
  { status: 'disch-at', biz: 'Dry Cargo', contractType: 'coa', vessel: 'EASTERN GLORY', id: 'COA-065-2026-D3', operator: 'Shantanu Saxena', charterer: 'Meridian Chartering Ltd', shipper: 'Global Grain Exports', owner: 'Neptune Ship Management', port: 'Busan (KOR)', eta: '18-Sep-2026 (ARRVD)', cargo: 'Corn', qtyMt: 60000, laycan: '18-Sep/18-Sep-2026', agent: 'Busan Shipping Agency', broker: 'Howe Robinson', demRate: 14000, disPorts: 'Busan (KOR)', remarks: '—' },
  { status: 'disch-at', biz: 'Gas', contractType: 'tc', vessel: 'NORTHERN COMET', id: 'TC-3210', operator: 'Nigel Nesbitt', charterer: 'Falcon Gas Chartering', shipper: '—', owner: 'Orient Fleet Owners', port: 'Dahej (IND)', eta: '17-Sep-2026 (ARRVD)', cargo: 'LNG', qtyMt: 41000, laycan: '17-Sep/17-Sep-2026', agent: 'Dahej Port Agency', broker: 'Affinity LNG', demRate: 19500, disPorts: 'Dahej (IND)', remarks: '—' },
  { status: 'disch-at', biz: 'Tanker', contractType: 'relet', vessel: 'CRIMSON HORIZON', id: 'RELET-4401', masterContract: 'PERIOD-2026-04', operator: 'Oreanna Acosta A.', charterer: 'Orient Bulk Pte Ltd', shipper: 'Bagadiya Brothers Pvt Ltd', owner: 'Solstice Tanker Owners', port: 'Fujairah (UAE)', eta: '18-Sep-2026 (ARRVD)', cargo: 'Crude Oil', qtyMt: 15000, laycan: '18-Sep/18-Sep-2026', agent: 'Gulf Agency Company', broker: 'Poten & Partners', demRate: 8500, disPorts: 'Fujairah (UAE)', remarks: 'Relet under the period fixture above' },
];

// Daily Positions page business type ids (freight_cost_estimete_master.ESTIMATE_TYPE)
const BUSINESS_TYPE_ID = { Gas: '1', Tanker: '2', 'Dry Cargo': '3' };

export function isDailyPositionsSampleEnabled(env = process.env) {
  const value = String(env.DAILY_POSITIONS_SAMPLE_DATA ?? '').trim().toLowerCase();
  return !['0', 'false', 'off', 'no'].includes(value);
}

/** Same response shape as dbDailyPositionReport, built from the sample vessels. */
export function dailyPositionsSampleReport(filters = {}) {
  const coa = String(filters.selVoyageType || 'VC').toUpperCase() === 'COA';
  const businessType = String(filters.selBType || '').trim();
  const perSection = new Map();
  const operatorCounts = new Map();
  const records = SAMPLE_ROWS
    .map((row, index) => ({ row, number: index + 1 }))
    .filter(({ row }) => (row.contractType === 'coa') === coa)
    .filter(({ row }) => !businessType || BUSINESS_TYPE_ID[row.biz] === businessType)
    .map(({ row, number }) => {
      const srNo = (perSection.get(row.status) || 0) + 1;
      perSection.set(row.status, srNo);
      operatorCounts.set(row.operator, (operatorCounts.get(row.operator) || 0) + 1);
      return {
        id: `sample-${row.status}-${number}`,
        comId: '',
        status: row.status,
        srNo,
        contractType: row.contractType,
        vesselName: row.vessel,
        charterer: row.charterer,
        shipper: row.shipper,
        owner: row.owner,
        cargo: row.cargo,
        broker: row.broker,
        // the map popup appends the discharge ports to the port; the mock used a dash for none
        disPorts: row.disPorts === '—' ? '' : row.disPorts,
        laycan: row.laycan,
        nomVoyage: row.id,
        operator: row.operator,
        port: row.port,
        eta: row.eta,
        qty: String(row.qtyMt),
        agent: row.agent,
        demRate: row.demRate ? String(row.demRate) : '',
        remarks: row.remarks,
      };
    });
  const operators = [...operatorCounts.keys()].sort().map((name) => ({
    id: name,
    name,
    count: operatorCounts.get(name),
  }));
  return {
    records,
    recordsTotal: records.length,
    operators,
    operatorTotal: records.length,
    isMgmtUser: isMgmtUser(),
    sample: true,
  };
}
