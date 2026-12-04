import PDFDocument from 'pdfkit';
import { dbGetTcPaymentAdviceForPdf } from './tcPaymentAdviceDb.js';
import { amountInWordsUsd } from './freightInvoicePdfService.js';

const HEADER_COLOUR = '#115570';
const GREY = '#9a9a9a';
const TEXT = '#111111';
const MARGIN = { top: 70, right: 40, bottom: 90, left: 40 };

const CURRENCY_NAMES = {
  EURO: 'EURO', USD: 'US DOLLARS', AUD: 'AUSTRALIAN DOLLARS', GBP: 'POUNDS STERLING', INR: 'INDIAN RUPEES',
  AED: 'EMIRATI DIRHAMS', JPY: 'JAPANESE YEN', SGD: 'SINGAPORE DOLLARS', ZAR: 'SOUTH AFRICAN RAND',
  MAD: 'MOROCCAN DIRHAMS', NZD: 'NEW ZEALAND DOLLARS',
};

export function formatAmount(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0.00';
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Legacy convert_number_to_words(amount, currency): USD words with the currency name swapped in. */
export function amountInWords(value, currency = 'USD') {
  const n = Number(value) || 0;
  const words = amountInWordsUsd(Math.abs(n)).replace(/^US DOLLARS/, CURRENCY_NAMES[currency] || String(currency).toUpperCase());
  return n < 0 ? `MINUS ${words}` : words;
}

function safeFilename(input) {
  return String(input || 'Payment-TC').replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-');
}

function todayDmy() {
  const d = new Date();
  return `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;
}

/** Draws the Legacy header and footer on every buffered page (A:13397-13430). */
function drawFrame(doc, data) {
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i);
    const { left, right } = MARGIN;
    const width = doc.page.width - left - right;
    const saved = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;

    doc.font('Helvetica-Bold').fontSize(25).fillColor(HEADER_COLOUR)
      .text(data.ownerName || '', left, 22, { width, align: 'center', lineBreak: false });
    doc.moveTo(left, 58).lineTo(left + width, 58).lineWidth(0.5).strokeColor(GREY).stroke();

    const footerTop = doc.page.height - 78;
    doc.moveTo(left, footerTop).lineTo(left + width, footerTop).lineWidth(0.5).strokeColor(GREY).stroke();
    doc.font('Helvetica').fontSize(8).fillColor(TEXT);
    doc.text(data.ownerFooter || '', left, footerTop + 4, { width, align: 'center' });
    doc.text(`Tel: ${data.ownerPhone || ''} | Fax: ${data.ownerFax || ''}`, left, doc.y, { width, align: 'center' });
    doc.text(`Email: ${data.ownerEmail || ''} | Web: www.bainbridgenav.com`, left, doc.y, { width, align: 'center' });

    doc.page.margins.bottom = saved;
  }
}

/** A payment advice payload as the Legacy PDF 79 layout. */
export async function renderTcPaymentAdvicePdf(data) {
  const doc = new PDFDocument({
    size: 'A4',
    margins: MARGIN,
    bufferPages: true,
    info: { Title: `${data.invType} Payment TC`, Author: 'Zafira' },
  });
  const chunks = [];
  doc.on('data', (chunk) => chunks.push(chunk));

  const left = MARGIN.left;
  const width = doc.page.width - MARGIN.left - MARGIN.right;
  const bottomLimit = () => doc.page.height - MARGIN.bottom;
  const ensure = (height) => {
    if (doc.y + height > bottomLimit()) doc.addPage();
  };
  const textHeight = (text, w, size, font = 'Helvetica') => {
    doc.font(font).fontSize(size);
    return doc.heightOfString(String(text ?? ''), { width: w });
  };

  /** One bordered row of cells: [{ text, width, bold, align }]. */
  const row = (cells, { size = 9, border = true } = {}) => {
    const pad = 3;
    const height = Math.max(...cells.map((c) => textHeight(c.text, c.width - pad * 2, size, c.bold ? 'Helvetica-Bold' : 'Helvetica'))) + pad * 2;
    ensure(height);
    const y = doc.y;
    let x = left;
    for (const cell of cells) {
      if (border) doc.rect(x, y, cell.width, height).lineWidth(0.4).strokeColor(GREY).stroke();
      doc.font(cell.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor(TEXT)
        .text(String(cell.text ?? ''), x + pad, y + pad, { width: cell.width - pad * 2, align: cell.align || 'left' });
      x += cell.width;
    }
    doc.x = left;
    doc.y = y + height;
  };

  // Info grid, 48/47/48/47 (mm in Legacy).
  const quarter = [48, 47, 48, 47].map((part) => (part / 190) * width);
  const info = [
    ['PO No.', data.poNo, 'Contract Ref.', data.cpDate ? `CP Date ${data.cpDate}` : ''],
    ['PO Date', data.poDate, 'Incoming Invoice Date', data.incomInvoiceDate],
    ['Vessel', data.vesselName, 'Payment Type', 'Other'],
  ];
  doc.y = MARGIN.top;
  for (const r of info) {
    row([
      { text: r[0], width: quarter[0], bold: true },
      { text: r[1], width: quarter[1] },
      { text: r[2], width: quarter[2], bold: true },
      { text: r[3], width: quarter[3] },
    ]);
  }

  const half = width / 2;
  row([{ text: 'Payment To:', width: half, bold: true }, { text: 'Payment From:', width: half, bold: true }]);
  row([
    { text: `${data.payeeName}${data.payeeAddress ? `\n${data.payeeAddress}` : ''}`, width: half },
    { text: [data.ownerName, data.ownerStreet, data.ownerCity].filter(Boolean).join('\n'), width: half },
  ]);
  row([{ text: 'Payment Terms', width, bold: true }]);
  row([{ text: data.paymentTerms, width }]);
  doc.moveDown(0.5);

  // Table: Description | Amount(USD), 150/40.
  const descW = (150 / 190) * width;
  const amtW = width - descW;
  const tableTop = doc.y;
  const line = (label, amount, { bold = false, size = 9 } = {}) => {
    const h = Math.max(textHeight(label, descW - 6, size, bold ? 'Helvetica-Bold' : 'Helvetica'), 11) + 4;
    ensure(h);
    const y = doc.y;
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor(TEXT)
      .text(label, left + 3, y + 2, { width: descW - 6, lineBreak: true });
    if (amount !== '') {
      doc.text(amount, left + descW, y + 2, { width: amtW - 6, align: 'right', lineBreak: false });
    }
    doc.x = left;
    doc.y = y + h;
  };
  row([
    { text: 'Description', width: descW, bold: true },
    { text: 'Amount(USD)', width: amtW, bold: true, align: 'right' },
  ]);
  line(data.invType, formatAmount(data.amount));
  line(data.shortDesc, '');
  line(data.description, '');
  for (const paid of data.paidRows) line(`Amount Paid ${paid.incomInvoiceNo}`, formatAmount(paid.amount));

  const section = (title, rows, sign, labelOf) => {
    if (!rows.length) return;
    line(title, '', { bold: true });
    for (const r of rows) line(labelOf(r), `(${sign}) ${formatAmount(r.amount)}`);
  };
  const adjLabel = (r) => `     ${r.vesselName}-${r.description}`;
  const plainLabel = (r) => `     ${r.description}`;
  section('Add Adjustment:', data.addAdjRows, '+', adjLabel);
  section('Additional:', data.addRows, '+', plainLabel);
  section('Less Adjustment:', data.lessAdjRows, '-', adjLabel);
  section('Less:', data.lessRows, '-', plainLabel);

  line('Total Amount', formatAmount(data.finalAmount), { bold: true });
  if (data.exchangeRate > 0) {
    line(`Total Amount In(${data.exchangeCurrency})`, formatAmount(data.finalAmount * data.exchangeRate), { bold: true });
  }
  // Outer box (single page tables only; a page break leaves the box on the first page).
  if (doc.y > tableTop && doc.y <= bottomLimit()) {
    doc.rect(left, tableTop, width, doc.y - tableTop).lineWidth(0.6).strokeColor(TEXT).stroke();
  }
  doc.moveDown(0.8);

  ensure(40);
  doc.font('Helvetica').fontSize(10).fillColor(TEXT).text('Total amount in words:', left, doc.y, { width });
  doc.fontSize(9).text(amountInWords(data.finalAmount, 'USD'), left, doc.y, { width });
  if (data.exchangeRate > 0) {
    doc.moveDown(0.8);
    ensure(40);
    doc.fontSize(10).text('Total amount in words:', left, doc.y, { width });
    doc.fontSize(9).text(
      amountInWords((data.finalAmount * data.exchangeRate).toFixed(2), data.exchangeCurrency),
      left,
      doc.y,
      { width },
    );
  }

  if (data.bank) {
    // Legacy breaks the page when Y > 230mm of 297mm.
    if (doc.y > doc.page.height * (230 / 297)) doc.addPage();
    doc.moveDown(1);
    doc.font('Helvetica-Bold').fontSize(11).text('Banking Details', left, doc.y, { width });
    doc.moveDown(0.3);
    doc.font('Helvetica').fontSize(9);
    if (data.bank.rows.length) {
      for (const r of data.bank.rows) {
        ensure(14);
        doc.text(`${r.label} : ${r.value}`, left, doc.y, { width });
      }
    } else if (data.bank.text) {
      doc.text(data.bank.text, left, doc.y, { width });
    }
  }

  doc.moveDown(0.6);
  ensure(16);
  doc.font('Helvetica-Oblique').fontSize(9)
    .text('* This is a system generated invoice and no signatures are required', left, doc.y, { width });

  drawFrame(doc, data);

  return new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

export async function generateTcPaymentAdvicePdf(paymentId) {
  const data = await dbGetTcPaymentAdviceForPdf(paymentId);
  const buffer = await renderTcPaymentAdvicePdf(data);
  const filename = `${safeFilename(`${data.invType} Payment TC (${data.vesselName}) ${todayDmy()}`)}.pdf`;
  return { buffer, filename, data };
}
