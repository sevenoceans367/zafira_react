import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { dbGetRequestPortCostForPdf } from './requestPortCostDb.js';

/**
 * Operational Costs payment PDF — layout of Bainbridge Legacy allPdf.php
 * req_pdf() (FPDF, A4, mm grid). Bainbridge-only parts (B2B FEE tax rows,
 * "Total Amount in exchanged Currency") are left out, as on the page.
 */

const LOGO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'zafira-pdf-logo.jpg');
const MM = 72 / 25.4;
const MARGIN = 10 * MM;
const FONT = 8.5;
const TEXT = '#000000';
const TITLE = '#2a7ab8';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parts(value) {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(String(value).slice(0, 10));
  if (Number.isNaN(d.getTime()) || d.getFullYear() <= 1970) return null;
  return { d: String(d.getDate()).padStart(2, '0'), m: d.getMonth(), y: d.getFullYear() };
}

/** PHP date("d-M-Y"). */
function dMY(value) {
  const p = parts(value);
  return p ? `${p.d}-${MONTHS[p.m]}-${p.y}` : '';
}

/** PHP date("d-m-Y"). */
function dmY(value) {
  const p = parts(value);
  return p ? `${p.d}-${String(p.m + 1).padStart(2, '0')}-${p.y}` : '';
}

/** Legacy getNumberFormat: number_format(…, 2) with negatives as "( 1,234.00 )". */
function numberFormat(value) {
  const n = Number(value) || 0;
  const s = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return n < 0 ? `( ${s} )` : s;
}

function raw(value) {
  return value == null ? '' : String(value);
}

function safeFilename(input) {
  return String(input || 'Payment').replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-').trim();
}

class Sheet {
  constructor(doc, company) {
    this.doc = doc;
    this.company = company;
    this.width = doc.page.width - MARGIN * 2;
    this.bottom = doc.page.height - 22 * MM;
    doc.on('pageAdded', () => this.decorate());
    this.decorate();
  }

  decorate() {
    const { doc } = this;
    try {
      doc.image(LOGO, 83 * MM, 5 * MM, { fit: [40 * MM, 18 * MM], align: 'center' });
    } catch {
      // Logo is optional; keep rendering without it.
    }
    const ruleY = 27 * MM;
    doc.moveTo(0, ruleY).lineTo(doc.page.width, ruleY).lineWidth(0.4).stroke('#888');

    const footY = doc.page.height - 20 * MM;
    doc.moveTo(0, footY).lineTo(doc.page.width, footY).lineWidth(0.4).stroke('#888');
    const { footer, phone, email } = this.company;
    doc.font('Helvetica').fontSize(7.5).fillColor(TITLE);
    if (footer) doc.text(footer, MARGIN, footY + 3, { width: this.width, align: 'center', lineBreak: false });
    doc.text(`Tel: ${phone}  email: ${email}`, MARGIN, footY + 13, { width: this.width, align: 'center', lineBreak: false });
    doc.x = MARGIN;
    doc.y = ruleY + 3 * MM;
  }

  ensure(height) {
    if (this.doc.y + height > this.bottom) this.doc.addPage();
  }

  gap(mm) {
    this.doc.y += mm * MM;
  }

  heading(text) {
    this.ensure(8 * MM);
    this.doc.font('Helvetica').fontSize(11).fillColor(TITLE)
      .text(text, MARGIN, this.doc.y, { width: this.width });
    this.gap(1.5);
  }

  /** FPDF Row1 (no borders) / Row (bordered) with widths in mm. */
  row(cells, widthsMm, aligns, { border = false, bold = false } = {}) {
    const { doc } = this;
    const scale = Math.min(1, this.width / (widthsMm.reduce((a, b) => a + b, 0) * MM));
    const widths = widthsMm.map((w) => w * MM * scale);
    const pad = border ? 2 : 1;
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(FONT);
    const heights = cells.map((c, i) => doc.heightOfString(raw(c), { width: widths[i] - pad * 2 }));
    const h = Math.max(FONT + 3, ...heights) + pad * 2;
    this.ensure(h);
    const y = doc.y;
    let x = MARGIN;
    cells.forEach((c, i) => {
      if (border) doc.rect(x, y, widths[i], h).lineWidth(0.5).stroke('#000');
      doc.fillColor(TEXT).text(raw(c), x + pad, y + pad, {
        width: widths[i] - pad * 2,
        align: { L: 'left', C: 'center', R: 'right' }[aligns[i]] || 'left',
      });
      x += widths[i];
    });
    doc.x = MARGIN;
    doc.y = y + h;
  }

  table(title, rows) {
    if (!rows.length) return;
    this.gap(5);
    this.heading(title);
    this.row(['S.No.', 'Description', 'Amount'], [20, 90, 80], ['C', 'C', 'C'], { border: true, bold: true });
    rows.forEach((r, i) => this.row([i + 1, r.description, r.amount], [20, 90, 80], ['C', 'L', 'R'], { border: true }));
  }
}

export async function generateRequestPortCostPdf(reqId) {
  const data = await dbGetRequestPortCostForPdf(reqId);
  const name = `${data.costType} : ${data.costDesc}`;
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: MARGIN, right: MARGIN, bottom: 0, left: MARGIN },
    info: { Title: 'Payment Report Pdf', Author: 'Seven Oceans Holdings', Subject: 'Payment Report Pdf' },
  });
  const chunks = [];
  doc.on('data', (chunk) => chunks.push(chunk));
  const sheet = new Sheet(doc, data.company);

  const GRID = [25, 5, 32, 29, 5, 31, 33, 5, 35];
  const GRID_A = ['L', 'C', 'L', 'L', 'C', 'L', 'L', 'C', 'L'];
  sheet.heading(`Account ${name}`);
  sheet.row(['Payment Type', ':', data.accountType, 'Payment No/Description', ':', data.paymentNo, 'CP Date', ':', data.cpDate], GRID, GRID_A);
  sheet.row(['Date', ':', dMY(data.date), 'Nom ID', ':', data.nomId, 'Vessel', ':', data.vesselName], GRID, GRID_A);
  sheet.row(['Vendor', ':', data.vendorName, 'Remarks', ':', data.remarks, 'Voyage No.', ':', data.voyageNo], GRID, GRID_A);
  sheet.row(['Vendor Invoice Amount (USD)', ':', numberFormat(data.invoiceAmt), 'Exchange Rate', ':', raw(data.exchangeRate), '', '', ''], GRID, GRID_A);
  sheet.row(['Cost Type Desc.', ':', data.costType, 'Invoice Date', ':', dMY(data.invoiceDate), '', '', ''], GRID, GRID_A);

  const prefix = data.voyageNo.charAt(0);
  if (prefix === 'U' || prefix === 'S') {
    sheet.gap(2);
    const rate = Number(data.exchangeRate) > 0 ? raw(data.exchangeRate) : '-';
    const xDate = dmY(data.exchangeDate) || '-';
    sheet.row(['Payment From ', ':', prefix === 'U' ? 'DUBAI AC' : 'SINGAPORE AC', 'Exchange Rate ', ':', rate, 'Exchange Date ', ':', xDate], GRID, GRID_A);
  }

  sheet.gap(5);
  sheet.heading(`Account ${name}: Details`);
  const DETAIL = [35, 5, 27, 19, 5, 31, 33, 5, 40];
  const DETAIL_A = ['L', 'C', 'R', 'L', 'C', 'L', 'L', 'C', 'L'];
  sheet.row(['Total Payable (USD)', ':', numberFormat(data.invoiceAmt)], DETAIL.slice(0, 3), DETAIL_A);
  data.paidBefore.forEach((amount, i) => {
    sheet.row([`Amount Paid ${i + 1} (USD)`, ':', numberFormat(amount)], DETAIL.slice(0, 3), DETAIL_A);
  });
  sheet.row(['Balance Outstanding (USD)', ':', data.balOutstandings], DETAIL.slice(0, 3), DETAIL_A);
  sheet.gap(5);

  sheet.table('Add Adjustment', data.adjAdd);
  sheet.table('Add', data.add);
  sheet.table('Less Adjustment', data.adjSub);
  sheet.table('Less', data.sub);

  sheet.gap(10);
  sheet.heading(`Account ${data.costType} : Requested To Pay/Recover`);
  const rate = Number(data.exchangeRate);
  if (rate) {
    sheet.row([`Net Payable (${data.exchangeCurrency})`, ':', numberFormat(Number(data.reqToPay) * rate)], DETAIL.slice(0, 3), DETAIL_A);
  } else {
    sheet.row(['Net Payable (USD)', ':', raw(data.reqToPay)], DETAIL.slice(0, 3), DETAIL_A);
  }

  sheet.gap(5);
  sheet.heading('Banking Details');
  data.bank.lines.forEach((text) => sheet.row(['', '', text], [35, 5, 150], ['L', 'C', 'L']));

  if (data.pendingEarlier.length) {
    sheet.gap(5);
    const widths = [20, 30, 40, 40, 30, 30];
    sheet.row(['S.No.', 'Cost Type', 'Cost Desc.', 'Vendor', 'Payment No.', 'Requested To Pay'], widths, ['C', 'C', 'C', 'C', 'C', 'C'], { border: true, bold: true });
    data.pendingEarlier.forEach((r, i) => {
      sheet.row([i + 1, data.costType, data.costDesc, r.vendorName, r.paymentNo, r.reqToPay], widths, ['C', 'L', 'L', 'L', 'L', 'R'], { border: true });
    });
  }

  const buffer = await new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
  return { buffer, filename: `${safeFilename(`Payment Grid ${data.voyageNo} ${data.paymentNo}`)}.pdf` };
}
