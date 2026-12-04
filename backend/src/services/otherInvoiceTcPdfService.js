import PDFDocument from 'pdfkit';
import { dbGetOtherInvoiceForPdf } from './otherInvoiceDb.js';
import { amountInWordsUsd } from './freightInvoicePdfService.js';

/**
 * PDF 68 (Legacy create_tc_other_invoice_pdf, allPdf.php:29117): the TC Other Invoice / Credit Note.
 * Sections, labels and row order follow Legacy; the owner logo is not reproduced.
 */
const BLUE = '#2f6db5';
const TEXT = '#000000';
const MUTED = '#555555';
const RULE = '#9aa5ad';
const MARGIN = 30;
const HSN_CODE = '996521';
const PAGE_WIDTH = 595.28 - MARGIN * 2;

/** Legacy column widths are in mm of a 190 mm body; scale them to the page body. */
const mm = (value) => (value * PAGE_WIDTH) / 190;

function safeFilename(input) {
  return String(input || 'Other-Invoice').replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-');
}

function money(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0.00';
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function clean(value) {
  return String(value ?? '').replace(/[^\t\n\x20-\x7E]/g, '').trim();
}

function line(...parts) {
  return parts.map(clean).filter(Boolean).join(' ');
}

function wordsIn(amount, currency) {
  const words = amountInWordsUsd(amount);
  return currency && currency !== 'USD' ? words.replace(/^US DOLLARS/, currency) : words;
}

function ownerTaxLine(data) {
  if (Number(data.taxApplicable) === 1) {
    return Number(data.gstVat) === 1
      ? `GSTIN/UIN : ${clean(data.owner.VAT_NUMBER)}`
      : `TAX REGISTRATION No. (TRN) : ${clean(data.owner.VAT_NUMBER)}`;
  }
  return 'TAX REGISTRATION No. (TRN) :';
}

function drawHeader(doc, data) {
  const { owner } = data;
  doc.font('Helvetica-Bold').fontSize(16).fillColor(BLUE)
    .text(clean(owner.NAME), MARGIN, 22, { width: PAGE_WIDTH, align: 'right' });
  doc.font('Helvetica').fontSize(10).fillColor(TEXT)
    .text(line(owner.STREET_1, owner.CITY, owner.COUNTRY, owner.CITY_POSTAL_CODE), MARGIN, doc.y + 1, { width: PAGE_WIDTH, align: 'right' });
  doc.font('Helvetica').fontSize(9).fillColor(TEXT)
    .text(ownerTaxLine(data), MARGIN, doc.y + 1, { width: PAGE_WIDTH, align: 'right' });
  const y = doc.y + 4;
  doc.moveTo(MARGIN, y).lineTo(MARGIN + PAGE_WIDTH, y).strokeColor(RULE).lineWidth(0.8).stroke();
  doc.x = MARGIN;
  doc.y = y + 10;
}

function drawFooters(doc, data) {
  const { owner } = data;
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i += 1) {
    doc.switchToPage(i);
    const { bottom } = doc.page.margins;
    doc.page.margins.bottom = 0;
    const y = doc.page.height - 52;
    doc.moveTo(MARGIN, y).lineTo(MARGIN + PAGE_WIDTH, y).strokeColor(RULE).lineWidth(0.8).stroke();
    doc.font('Helvetica').fontSize(8).fillColor(MUTED)
      .text(line(clean(owner.NAME), owner.STREET_1, owner.CITY, owner.COUNTRY, owner.CITY_POSTAL_CODE), MARGIN, y + 6, { width: PAGE_WIDTH, align: 'center' })
      .text(`Tel: ${clean(owner.PHONE)}  email: ${clean(owner.EMAILID)}`, MARGIN, y + 18, { width: PAGE_WIDTH, align: 'center' });
    doc.page.margins.bottom = bottom;
  }
}

/** One bordered table row. cells: { text, width (mm), bold, align, fill }. Breaks the page when needed. */
function tableRow(doc, data, cells, { size = 9, pad = 4, border = true } = {}) {
  const heights = cells.map((cell) => {
    doc.font(cell.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(cell.size || size);
    return doc.heightOfString(String(cell.text ?? ''), { width: mm(cell.width) - pad * 2 }) + pad * 2;
  });
  const height = Math.max(16, ...heights);
  if (doc.y + height > doc.page.height - 70) {
    doc.addPage();
    drawHeader(doc, data);
  }
  const y = doc.y;
  let x = MARGIN;
  for (const cell of cells) {
    const width = mm(cell.width);
    if (cell.fill) doc.rect(x, y, width, height).fill(cell.fill);
    if (border) doc.rect(x, y, width, height).strokeColor(RULE).lineWidth(0.6).stroke();
    doc.font(cell.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(cell.size || size)
      .fillColor(cell.color || TEXT)
      .text(String(cell.text ?? ''), x + pad, y + pad, { width: width - pad * 2, align: cell.align || 'left' });
    x += width;
  }
  doc.x = MARGIN;
  doc.y = y + height;
}

function heading(doc, data, text) {
  tableRow(doc, data, [{ text, width: 190, bold: true }], { border: false, pad: 2 });
}

export async function generateTcOtherInvoicePdf(invoiceId) {
  const data = await dbGetOtherInvoiceForPdf(invoiceId, 'tc');
  const credit = data.invoiceType === 'Credit';
  const title = credit ? 'Credit Note' : 'Invoice';
  const amountTitle = credit ? 'to Credit' : 'Invoiced';
  const { vendor, owner, bank } = data;

  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: MARGIN, right: MARGIN, bottom: 60, left: MARGIN },
    bufferPages: true,
    info: { Title: `Generate TC Hire ${title} Pdf`, Author: 'Zafira' },
  });
  const chunks = [];
  doc.on('data', (chunk) => chunks.push(chunk));
  const done = new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  drawHeader(doc, data);

  const four = (a, b, c, d) => tableRow(doc, data, [
    { text: a, width: 48 }, { text: b, width: 47 }, { text: c, width: 48 }, { text: d, width: 47 },
  ]);
  four(`${title} No.`, data.invoiceNo, 'Contract Ref.', `CP Date ${data.cpDate}`);
  four(`${title} Date`, data.invoiceDate, 'Due Date', data.dueDate);
  four('Vessel', data.vesselName, `${title} Type`, 'Other');
  four('Place', clean(owner.CITY), '', '');
  doc.y += 8;

  const two = (a, b, opts = {}) => tableRow(doc, data, [
    { text: a, width: 95, ...opts }, { text: b, width: 95, ...opts },
  ]);
  two(`${title} To:`, `${title} From:`, { bold: true, size: 10 });
  const vendorBlock = [
    clean(vendor.NAME),
    clean(vendor.STREET_1),
    [clean(vendor.CITY), line(vendor.COUNTRY, vendor.CITY_POSTAL_CODE)].filter(Boolean).join(', '),
  ].join('\n');
  const ownerBlock = [
    clean(owner.NAME),
    clean(owner.STREET_1),
    [clean(owner.CITY), line(owner.COUNTRY, owner.CODE)].filter(Boolean).join(', '),
  ].join('\n');
  two(vendorBlock, ownerBlock, { size: 9 });
  if (Number(data.taxApplicable) === 1) {
    const label = Number(data.gstVat) === 1 ? 'GSTIN/UIN : ' : 'TAX REGISTRATION No. (TRN) : ';
    two(`${label}${clean(vendor.VAT_NUMBER)}`, `${label}${clean(owner.VAT_NUMBER)}`, { size: 9 });
  }
  doc.y += 8;

  heading(doc, data, 'Payment Terms');
  tableRow(doc, data, [{ text: data.paymentTerms, width: 190 }]);
  doc.y += 8;

  // Amount table: Description | Amount(USD)
  const amountRow = (text, value, opts = {}) => tableRow(doc, data, [
    { text, width: 150, bold: opts.bold },
    { text: value, width: 40, align: 'right', bold: opts.bold },
  ]);
  tableRow(doc, data, [
    { text: 'Description', width: 150, bold: true, fill: '#e8eef2' },
    { text: 'Amount(USD)', width: 40, bold: true, align: 'right', fill: '#e8eef2' },
  ]);
  amountRow(data.identity, money(data.amount));
  amountRow(data.shortDesc, '');
  amountRow(data.description, '');

  amountRow('Add Adjustment:', '', { bold: true });
  for (const adj of data.addAdjRows) {
    amountRow(`     ${adj.vesselName}-${adj.description}`, `(+) ${money(adj.amount)}`);
  }
  amountRow('Additional:', '', { bold: true });
  for (const row of data.addRows) amountRow(`     ${row.description}`, `(+) ${money(row.amount)}`);
  amountRow('Less Adjustment:', '', { bold: true });
  for (const adj of data.lessAdjRows) {
    amountRow(`     ${adj.vesselName}-${adj.description}`, `(-) ${money(adj.amount)}`);
  }
  amountRow('Less:', '', { bold: true });
  for (const row of data.subRows) amountRow(`     ${row.description}`, `(-) ${money(row.amount)}`);

  if (Number(data.taxApplicable) === 1) {
    if (Number(data.gstVat) === 1) {
      if (data.igstPercent > 0) {
        amountRow(`     IGST Output(${data.igstPercent}%)`, `(+) ${money(data.igstAmount)}`);
      } else {
        amountRow(`     SGST Output(${data.sgstPercent}%)`, `(+) ${money(data.sgstAmount)}`);
        amountRow(`     CGST Output(${data.cgstPercent}%)`, `(+) ${money(data.cgstAmount)}`);
      }
    } else {
      amountRow(`     VAT Output(${data.vatPercent}%)`, `(+) ${money(data.vatAmount)}`);
    }
  }

  const converted = data.exchangeRate && data.exchangeRate !== 1;
  amountRow(`Total Amount ${amountTitle}`, money(data.netPayableTax), { bold: true });
  if (converted) {
    amountRow(`Total Amount ${amountTitle} (${data.exchangeCurrency})`, money(data.netPayableTax * data.exchangeRate), { bold: true });
  }
  tableRow(doc, data, [{ text: 'Total amount in words:', width: 190, bold: true }]);
  tableRow(doc, data, [{ text: wordsIn(data.netPayableTax, 'USD').toUpperCase(), width: 190 }]);
  if (converted) {
    tableRow(doc, data, [{
      text: wordsIn(data.netPayableTax * data.exchangeRate, data.exchangeCurrency).toUpperCase(),
      width: 190,
    }]);
  }
  doc.y += 8;

  if (Number(data.taxApplicable) === 1 && Number(data.gstVat) === 1) {
    tableRow(doc, data, [
      { text: 'HSN/SAC', width: 100, bold: true, fill: '#e8eef2' },
      { text: 'Taxable Value', width: 30, bold: true, align: 'right', fill: '#e8eef2' },
      { text: 'Rate', width: 30, bold: true, align: 'right', fill: '#e8eef2' },
      { text: 'Tax Amount', width: 30, bold: true, align: 'right', fill: '#e8eef2' },
    ]);
    const hsn = (rate, amount) => tableRow(doc, data, [
      { text: HSN_CODE, width: 100 },
      { text: String(data.finalAmount), width: 30, align: 'right' },
      { text: rate, width: 30, align: 'right' },
      { text: money(amount), width: 30, align: 'right' },
    ]);
    let total;
    if (data.igstPercent > 0) {
      hsn(`IGST ${data.igstPercent}%`, data.igstAmount);
      total = data.igstAmount;
    } else {
      hsn(`SGST ${data.sgstPercent}%`, data.sgstAmount);
      hsn(`CGST ${data.cgstPercent}%`, data.cgstAmount);
      total = data.sgstAmount + data.cgstAmount;
    }
    tableRow(doc, data, [
      { text: 'Total', width: 160, bold: true, align: 'right' },
      { text: money(total), width: 30, bold: true, align: 'right' },
    ]);
    doc.y += 8;
  }

  heading(doc, data, 'Remit To:');
  const remit = [
    clean(owner.NAME),
    `BENEFICIARY NAME: ${clean(bank.NAME)}`,
    `CORRESPONDENT BANK: ${clean(bank.BANK)}`,
    `ADDRESS: ${clean(bank.B_ADDRESS)}`,
    `ACCOUNT NUMBER: ${clean(bank.AC_NO)}`,
    `SWIFT CODE: ${clean(bank.BANK_SWIFT_CODE)}`,
    `IBAN No.: ${clean(bank.IBAN_NO)}`,
    ...(clean(bank.IFSC) ? [`IFSC: ${clean(bank.IFSC)}`] : []),
  ].join('\n');
  tableRow(doc, data, [
    { text: 'Beneficiary', width: 30, bold: true },
    { text: remit, width: 160 },
  ]);
  doc.y += 8;

  doc.font('Helvetica-Oblique').fontSize(8).fillColor(MUTED)
    .text(`* This is a system generated ${title.toLowerCase()} and no signatures are required`, MARGIN, doc.y, { width: PAGE_WIDTH });

  drawFooters(doc, data);
  doc.end();
  const buffer = await done;

  const today = new Date();
  const dmy = `${String(today.getDate()).padStart(2, '0')}-${String(today.getMonth() + 1).padStart(2, '0')}-${today.getFullYear()}`;
  const filename = `${safeFilename(`${data.identity} ${title} TC (${data.vesselName}) ${dmy}`)}.pdf`;
  return { buffer, filename };
}
