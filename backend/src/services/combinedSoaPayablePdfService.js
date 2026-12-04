import { buffer as readBuffer } from 'node:stream/consumers';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { appContext } from '../config.js';
import { getPool } from '../db.js';
import { dbDescribeTcLines } from './combinedSoaPayableDb.js';

const LOGO = fileURLToPath(new URL('../assets/zafira-pdf-logo.jpg', import.meta.url));
const MM = 72 / 25.4;
const BLUE = '#1b77a6';
const BLACK = '#000000';
const MARGIN = 10 * MM;
const META_WIDTHS = [16, 18, 17, 17, 17, 17, 17, 17, 17, 34];
const GRID_WIDTHS = [16, 18, 17, 17, 17, 17, 17, 17, 17, 17, 17];
const TOTAL_WIDTHS = [102, 17, 17, 17, 17, 17];
const CURRENCY_LABELS = new Map([
  ['EURO', 'Euro (EUR)'],
  ['USD', 'United States Dollar (USD)'],
  ['AUD', 'Australian dollar (AUD)'],
  ['GBP', 'United Kingdom Pound (GBP)'],
  ['INR', 'Indian Rupee (INR)'],
  ['AED', 'Emirati Dirham (AED)'],
  ['JPY', 'Japanese Yen (JPY)'],
  ['SGD', 'Singapore Doller (SGD)'],
]);
const BANK_FIELDS = [
  ['Beneficiary Name', 'NAME'],
  ['Beneficiary Address', 'ADDRESS'],
  ['Beneficiary Account No', 'ACCOUNTNO'],
  ['IBAN No', 'IBAN_NO'],
  ['IBAN Remarks', 'IBAN_REMARKS'],
  ['Beneficiary Bank Name', 'BANK_NAME'],
  ['Beneficiary Bank Address', 'BANK_ADDRESS'],
  ['Beneficiary Bank Swift Code', 'SWIFT_CODE'],
  ['US Corresponding Bank', 'US_CORRES_BANK'],
];
const FIXED_AMOUNT = new Intl.NumberFormat('en-US', {
  useGrouping: false,
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const SPOT_LINES = `
  SELECT e.VOYAGE_NO AS voyage, v.VESSEL_NAME AS vessel, r.NAME AS costType,
         CASE
           WHEN r.NAME_ID = 2 THEN CONCAT(COALESCE(g.NAME, ''), ' Nett')
           WHEN r.NAME_ID = 3 AND r.NAME = 'Operational Costs (Others)' THEN 'Brokerage Commission'
           WHEN r.NAME_ID = 3 AND r.NAME = 'Operational Costs' THEN o.NAME
           WHEN r.NAME_ID = 5 AND r.NAME IN ('Load Port Costs', 'Discharge Port Costs', 'Transit Port Costs')
             THEN CONCAT(COALESCE(port.PortName, ''), ' (', COALESCE(port.COUNTRY_KEY, ''), ')')
         END AS costDesc,
         CASE
           WHEN r.NAME_ID = 2 THEN b.COST
           WHEN r.NAME_ID = 3 AND r.NAME = 'Operational Costs (Others)' THEN br.BROKAGE_AMT
           WHEN r.NAME_ID = 3 AND r.NAME = 'Operational Costs' THEN op.RAW_AMOUNT
           WHEN r.NAME_ID = 5 AND r.NAME = 'Load Port Costs' THEN p.LOAD_PORT_COST
           WHEN r.NAME_ID = 5 AND r.NAME = 'Discharge Port Costs' THEN p.DISC_PORT_COST
           WHEN r.NAME_ID = 5 AND r.NAME = 'Transit Port Costs' THEN p.TRANSIT_PORT_COST
         END AS estimated,
         r.INVOICE_AMT AS invoiceAmount, CAST(r.INVOICE_DATE AS CHAR) AS invoiceDate,
         r.PAYMENT_NO AS paymentNo, r.TTL_OUTSTANDINGS AS actual, r.REMARKS AS remarks
    FROM request_master r
    LEFT JOIN freight_cost_estimete_master e ON e.FCAID = (
      SELECT FCAID FROM freight_cost_estimete_master
       WHERE COMID = r.COMID AND MODULEID = r.MODULEID ORDER BY FCAID DESC LIMIT 1
    )
    LEFT JOIN vessel_imo_master v ON v.VESSEL_IMO_ID = e.VESSEL_IMO_ID
    LEFT JOIN bunker_grade_master g ON r.NAME_ID = 2 AND g.BUNKERGRADEID = r.GRADEID
      AND g.MODULEID = r.MODULEID AND g.MCOMPANYID = r.MCOMPANYID
    LEFT JOIN freight_cost_estimete_slave8 b ON r.NAME_ID = 2 AND b.FCA_SLAVE8ID = (
      SELECT FCA_SLAVE8ID FROM freight_cost_estimete_slave8
       WHERE FCAID = e.FCAID AND IDENTIFY = 'SUPPLY' AND BUNKERGRADEID = r.GRADEID AND VENDORID = r.VENDOR
       ORDER BY FCA_SLAVE8ID LIMIT 1
    )
    LEFT JOIN freight_cost_estimete_slave4 br
      ON r.NAME_ID = 3 AND r.NAME = 'Operational Costs (Others)' AND br.FCA_SLAVE4ID = (
        SELECT FCA_SLAVE4ID FROM freight_cost_estimete_slave4
         WHERE FCAID = e.FCAID AND VENDORID = r.VENDOR ORDER BY FCA_SLAVE4ID LIMIT 1
      )
    LEFT JOIN freight_cost_estimete_slave3 op
      ON r.NAME_ID = 3 AND r.NAME = 'Operational Costs' AND op.FCA_SLAVE3ID = (
        SELECT FCA_SLAVE3ID FROM freight_cost_estimete_slave3
         WHERE FCAID = e.FCAID AND VENDORID = r.VENDOR AND RANDOMID = r.GRADEID
         ORDER BY FCA_SLAVE3ID LIMIT 1
      )
    LEFT JOIN owner_related_cost_master o ON o.OWNER_RCOSTID = op.IDENTY_ID AND o.MODULEID = r.MODULEID
    LEFT JOIN freight_cost_estimete_slave1 p ON r.NAME_ID = 5 AND p.FCA_SLAVEID = (
      SELECT FCA_SLAVEID FROM freight_cost_estimete_slave1
       WHERE FCAID = e.FCAID AND (
          (r.NAME = 'Load Port Costs' AND PORT_COSTLP_VENDOR = r.VENDOR AND FROM_PORT = r.GRADEID)
          OR (r.NAME = 'Discharge Port Costs' AND PORT_COSTDP_VENDOR = r.VENDOR AND TO_PORT = r.GRADEID)
          OR (r.NAME = 'Transit Port Costs' AND PORT_COSTTP_VENDOR = r.VENDOR AND FROM_PORT = r.GRADEID)
       ) ORDER BY FCA_SLAVEID LIMIT 1
    )
    LEFT JOIN port_master port ON port.PortId = r.GRADEID AND p.FCA_SLAVEID IS NOT NULL
   WHERE r.SOAID = ?
   ORDER BY r.REQ_ID
`;

const TC_LINES = `
  SELECT r.REQ_ID AS reqId, e.TC_NO AS voyage, v.VESSEL_NAME AS vessel, s.DESCRIPTION AS costDesc,
         CASE s.EXPENSETYPEID WHEN 1 THEN 'Charterer' WHEN 2 THEN 'Shipowner' ELSE 'Technical' END AS costType,
         s.OTHER_AMT AS estimated, r.INVOICE_AMT AS invoiceAmount,
         CAST(r.INVOICE_DATE AS CHAR) AS invoiceDate, r.PAYMENT_NO AS paymentNo,
         r.TTL_OUTSTANDINGS AS actual, r.REMARKS AS remarks
    FROM request_mastertc r
    LEFT JOIN chartering_estimate_tc_master e ON e.TCOUTID = (
      SELECT TCOUTID FROM chartering_estimate_tc_master
       WHERE COMID = r.COMID AND MODULEID = r.MODULEID ORDER BY TCOUTID DESC LIMIT 1
    )
    LEFT JOIN vessel_imo_master v ON v.VESSEL_IMO_ID = e.VESSEL_IMO_ID
    LEFT JOIN chartering_estimate_tc_slave2 s ON s.TC_SLAVE2ID = r.MAIN_TC_SLAVE
   WHERE r.SOAID = ?
   ORDER BY r.REQ_ID
`;

async function readPayment(variant, soaId) {
  const pool = getPool();
  if (!pool) throw new Error('Database is not configured');

  const isTc = variant === 'tc';
  const table = isTc ? 'combined_soa_payable_master_tc' : 'combined_soa_payable_master';
  const [[payment]] = await pool.execute(
    `SELECT SOA_NO AS soaNo, CAST(SOA_DATE AS CHAR) AS soaDate, EXCHANGE_CURRENCY AS currency,
            CAST(EXCHANGE_DATE AS CHAR) AS exchangeDate, EXCHANGE_RATE AS exchangeRate,
            BANKING_ID AS bankingId, VENDOR AS vendor
       FROM ${table} WHERE SOAID = ?`,
    [soaId],
  );
  if (!payment) {
    throw Object.assign(new Error('Combined SOA Payable not found'), { status: 404 });
  }

  const [[lines], [banks], [[company]]] = await Promise.all([
    pool.execute(isTc ? TC_LINES : SPOT_LINES, [soaId]),
    pool.execute(
      `SELECT b.NAME, b.ADDRESS, b.ACCOUNTNO, b.IBAN_NO, b.IBAN_REMARKS,
              b.BANK_NAME, b.BANK_ADDRESS, b.SWIFT_CODE, b.US_CORRES_BANK,
              b.RANDOMID = ? AS isSelected
         FROM vendor_master_slave b
        WHERE b.VENDORID = (SELECT VENDORID FROM vendor_master WHERE CODE = ? ORDER BY VENDORID LIMIT 1)
          AND (? OR b.RANDOMID = ?)
        ORDER BY b.SLAVEID`,
      [payment.bankingId, payment.vendor, isTc ? 1 : 0, payment.bankingId],
    ),
    pool.execute(
      `SELECT m.COMPANY_NAME AS name, COALESCE(NULLIF(v.FOOTER_DETAILS, ''), m.ADDRESS) AS address,
              COALESCE(NULLIF(v.PHONE, ''), m.PHONE_NO) AS phone, v.FAX AS fax,
              COALESCE(NULLIF(v.EMAILID, ''), m.EMAIL_ID) AS email
         FROM main_company m
         LEFT JOIN vendor_master v ON v.CODE = m.VENDOR_CODE
        WHERE m.MCOMPANYID = ?
        ORDER BY v.VENDORID LIMIT 1`,
      [appContext.companyId],
    ),
  ]);

  // TC: Legacy report 91 reads every line from the other-expense table, so owner-side-broker lines
  // print as "Technical" with no estimate. Use the same line resolution as the open page instead.
  if (isTc) {
    const views = await dbDescribeTcLines(soaId);
    for (const line of lines) {
      const view = views.get(String(line.reqId));
      if (!view) continue;
      line.costDesc = view.costDesc;
      line.costType = view.costType;
      line.estimated = view.estimated;
    }
  }

  return { payment, lines, banks, company };
}

function dateText(value) {
  if (!value || value === '1970-01-01' || value === '0000-00-00') return '';
  return value.split('-').reverse().join('-');
}

function fixedAmount(value) {
  const absolute = FIXED_AMOUNT.format(Math.abs(value));
  return value < 0 && absolute !== '0.00' ? `-${absolute}` : absolute;
}

function wrapText(text, width, measure) {
  const lines = [];
  for (const paragraph of String(text ?? '').replace(/\r/g, '').split('\n')) {
    let line = '';
    for (const word of paragraph.trim().split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (measure(next) <= width) {
        line = next;
        continue;
      }
      if (line) lines.push(line);
      line = word;
      if (measure(word) <= width) continue;

      line = '';
      for (const character of word) {
        if (line && measure(line + character) > width) {
          lines.push(line);
          line = '';
        }
        line += character;
      }
    }
    lines.push(line);
  }
  return lines;
}

class PaymentSheet {
  constructor(doc, company = {}) {
    this.doc = doc;
    this.company = company;
    this.newPage();
  }

  newPage() {
    const { doc, company } = this;
    doc.addPage();
    doc.image(LOGO, 83 * MM, 5 * MM, { width: 40 * MM, height: 18 * MM });
    doc.moveTo(MARGIN, 26 * MM).lineTo(200 * MM, 26 * MM).lineWidth(0.4).stroke('#b1afaf');

    this.y = 274 * MM;
    const footer = { size: 10, step: 4 * MM, horizontalScaling: 100, color: BLUE, centered: true, footer: true };
    this.row([company.name], [190], { ...footer, font: 'Helvetica-Bold', size: 11 });
    this.row([company.address], [190], footer);
    this.row([`Tel: ${company.phone ?? ''} | Fax: ${company.fax ?? ''}`], [190], footer);
    this.row([
      `Email: ${company.email ?? ''} | Web: ${process.env.COMPANY_WEBSITE || 'www.zafirast.com'}`,
    ], [190], footer);
    this.y = 29 * MM;
  }

  row(cells, widthsMm, {
    border = false, x = MARGIN, size = 10, color = BLACK, centered = false,
    font = 'Helvetica', horizontalScaling = 80, step = 5 * MM, footer = false,
  } = {}) {
    const { doc } = this;
    const pad = MM;
    const bottom = 271 * MM;
    const widths = widthsMm.map((width) => width * MM);
    const measureAt = (scaling) => (line) => doc.widthOfString(line, { horizontalScaling: scaling });
    doc.font(font).fontSize(size);
    // Squeeze a cell horizontally (down to 55%) so its longest word fits instead of breaking mid-word.
    const scalings = cells.map((cell, i) => {
      const room = widths[i] - 2 * pad;
      const longest = Math.max(0, ...String(cell ?? '').split(/\s+/).map(measureAt(horizontalScaling)));
      if (longest <= room) return horizontalScaling;
      return Math.max(55, Math.floor((horizontalScaling * room) / longest));
    });
    const columns = cells.map((cell, i) => wrapText(cell, widths[i] - 2 * pad, measureAt(scalings[i])));
    const lineCount = Math.max(...columns.map((lines) => lines.length));

    if (!footer && this.y + lineCount * step > bottom) this.newPage();

    let offset = 0;
    while (offset < lineCount) {
      const remaining = footer ? lineCount : Math.floor((bottom - this.y) / step);
      const count = Math.min(remaining, lineCount - offset);
      const height = count * step;
      let cellX = x;
      doc.font(font).fontSize(size).fillColor(color);

      columns.forEach((lines, i) => {
        const width = widths[i];
        if (border) doc.rect(cellX, this.y, width, height).lineWidth(0.45).stroke(BLACK);

        const scaling = scalings[i];
        lines.slice(offset, offset + count).forEach((line, lineIndex) => {
          if (!line) return;
          const textX = centered ? cellX + (width - measureAt(scaling)(line)) / 2 : cellX + pad;
          const textY = this.y + lineIndex * step + (step - size) / 2;
          doc.text(line, textX, textY, { lineBreak: false, horizontalScaling: scaling });
        });
        cellX += width;
      });

      offset += count;
      this.y += height;
      if (offset < lineCount) this.newPage();
    }
  }
}

export async function generateCombinedSoaPayablePdf({ variant, soaId }) {
  if (variant !== 'spot' && variant !== 'tc') {
    throw Object.assign(new Error('Invalid Combined SOA Payable variant'), { status: 400 });
  }

  const { payment, lines, banks, company } = await readPayment(variant, soaId);
  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    autoFirstPage: false,
    info: { Title: 'Combined SOA Payable', Author: 'Seven Oceans Holdings', Subject: 'Combined SOA Payable' },
  });
  const sheet = new PaymentSheet(doc, company);
  const selectedBank = banks.find((bank) => bank.isSelected);
  const bankSummary = [selectedBank?.NAME, selectedBank?.ACCOUNTNO, selectedBank?.IBAN_NO].join(' - ');
  const currency = payment.currency ?? '';
  const sourceCurrency = variant === 'tc' ? currency : 'USD';
  const rate = Number(payment.exchangeRate);
  sheet.row(['Combined SOA Payable'], [190], { size: 15, color: BLUE, centered: true, horizontalScaling: 100 });
  sheet.row([
    'Payment/SOA Date', dateText(payment.soaDate), 'Exchange Currency', CURRENCY_LABELS.get(currency),
    'Exchange Date', dateText(payment.exchangeDate), 'Exchange Rate', payment.exchangeRate,
    'Banking Details', bankSummary,
  ], META_WIDTHS, { border: true, color: BLUE });
  sheet.row([
    'Voyage No', 'Vessel Name', 'Cost Desc', 'Cost Type', 'Vendor Invoice Amount', 'Vendor Invoice Date',
    'Payment No', `Estimated Amount (${sourceCurrency})`, `Actual Amount (${sourceCurrency})`,
    `Exchange Amount (${currency})`, 'Remarks',
  ], GRID_WIDTHS, { border: true, color: BLUE });

  let estimatedTotal = 0;
  let actualTotal = 0;
  let exchangeTotal = 0;
  for (const line of lines) {
    const exchange = Number(line.actual) * rate;
    estimatedTotal += Number(line.estimated);
    actualTotal += Number(line.actual);
    exchangeTotal += exchange;
    sheet.row([
      line.voyage, line.vessel, line.costDesc, line.costType, line.invoiceAmount, dateText(line.invoiceDate),
      line.paymentNo, line.estimated, line.actual, fixedAmount(exchange), line.remarks,
    ], GRID_WIDTHS, { border: true });
  }

  // Spot calls number_format for all totals. TC prints the first two as PHP numeric strings.
  const moneyTotal = variant === 'spot' ? fixedAmount : (value) => Number(value.toPrecision(14));
  sheet.row([
    '', 'Total', moneyTotal(estimatedTotal), moneyTotal(actualTotal), fixedAmount(exchangeTotal), '',
  ], TOTAL_WIDTHS, { border: true });

  sheet.y += 5 * MM;
  sheet.row(['Banking Details'], [190], { size: 12, color: BLUE, step: 6 * MM });
  for (const bank of banks) {
    for (const [label, field] of BANK_FIELDS) {
      sheet.row([label, bank[field]], [50, 70], { x: 50 * MM, size: 11 });
    }
  }

  doc.end();
  // Legacy always names the file Combined_SOA_Payable.pdf; v5 adds the SOA number so downloads differ.
  const suffix = String(payment.soaNo || soaId).replace(/[^\w.-]/g, '_');
  return { buffer: await readBuffer(doc), filename: `Combined_SOA_Payable_${suffix}.pdf` };
}
