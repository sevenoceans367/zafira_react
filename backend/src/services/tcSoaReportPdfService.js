import PDFDocument from 'pdfkit';
import { getTcSoaReport } from './tcSoaReportService.js';

const BLUE = '#3c8dbc';
const BORDER = '#D7E1E6';
const TEXT = '#24313A';
const MUTED = '#5b6b75';
const HEADER_BG = '#E8EEF2';
const GROUP_BG = '#F4F7F9';
const FONT_SIZE = 8;
const ROW_HEIGHT = 16;

/** Column widths as fractions of the printable width. */
const COLUMNS = [
  { key: 'description', width: 0.25 },
  { key: 'basis', width: 0.21 },
  { key: 'estimated', width: 0.135, numeric: true },
  { key: 'colB', width: 0.135, numeric: true },
  { key: 'colC', width: 0.135, numeric: true },
  { key: 'balance', width: 0.135, numeric: true },
];

const SECTIONS = [
  { key: 'receivables', title: 'Receivables', fallback: ['Invoiced (USD)', 'Received (USD)'] },
  { key: 'payables', title: 'Payables', fallback: ['PO Made (USD)', 'Paid (USD)'] },
];

function safeFilename(input) {
  return String(input || 'Voyage-Cashflow').replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-');
}

function amount(value) {
  if (value == null || value === '') return '-';
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Pair a text label with the value after it: ['13500', 'Days', '30'] → '13500 · Days 30'. */
function basisText(cells) {
  const parts = [];
  for (let i = 0; i < cells.length; i += 1) {
    const isLabel = !/^[\d.,+-]+$/.test(cells[i]) && i + 1 < cells.length;
    parts.push(isLabel ? `${cells[i]} ${cells[i + 1]}` : cells[i]);
    if (isLabel) i += 1;
  }
  return parts.join(' · ');
}

function lineCells(row) {
  const cells = row.cells.map((cell) => String(cell ?? '').trim());
  const subtotal = !cells[0];
  return {
    subtotal,
    text: {
      description: subtotal ? cells[4] || 'Subtotal' : cells[0],
      basis: subtotal ? '' : basisText(cells.slice(1, 4).filter(Boolean)),
      estimated: amount(row.estimated),
      colB: amount(row.colB),
      colC: amount(row.colC),
      balance: amount(row.balance),
    },
  };
}

function createDocument(title) {
  const doc = new PDFDocument({
    size: 'A4',
    layout: 'landscape',
    margins: { top: 32, right: 28, bottom: 32, left: 28 },
    info: { Title: title, Author: 'Zafira' },
  });
  const chunks = [];
  doc.on('data', (chunk) => chunks.push(chunk));
  return { doc, chunks };
}

function finish(doc, chunks) {
  return new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

function drawSection(doc, section, { title, fallback }) {
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  const labels = section.labels || {};
  const headings = {
    description: 'Description',
    basis: 'Basis / Rate',
    estimated: labels.estimated || 'Estimated (USD)',
    colB: labels.colB || fallback[0],
    colC: labels.colC || fallback[1],
    balance: labels.balance || 'Balance (USD)',
  };

  const drawRow = (text, { fill = '#FFFFFF', bold = false, span = false } = {}) => {
    if (doc.y + ROW_HEIGHT > doc.page.height - doc.page.margins.bottom) {
      doc.addPage();
      drawRow(headings, { fill: HEADER_BG, bold: true });
    }
    const y = doc.y;
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(FONT_SIZE).fillColor(TEXT);
    if (span) {
      doc.rect(left, y, width, ROW_HEIGHT).fillAndStroke(fill, BORDER);
      doc.fillColor(TEXT).text(text, left + 4, y + 4, { width: width - 8, lineBreak: false });
    } else {
      let x = left;
      for (const column of COLUMNS) {
        const w = width * column.width;
        doc.rect(x, y, w, ROW_HEIGHT).fillAndStroke(fill, BORDER);
        doc.fillColor(TEXT).text(text[column.key], x + 4, y + 4, {
          width: w - 8,
          align: column.numeric ? 'right' : 'left',
          lineBreak: false,
          ellipsis: true,
        });
        x += w;
      }
    }
    doc.x = left;
    doc.y = y + ROW_HEIGHT;
  };

  if (doc.y + ROW_HEIGHT * 4 > doc.page.height - doc.page.margins.bottom) doc.addPage();
  doc.font('Helvetica-Bold').fontSize(11).fillColor(BLUE).text(title, left, doc.y);
  doc.moveDown(0.3);
  drawRow(headings, { fill: HEADER_BG, bold: true });

  for (const block of section.blocks || []) {
    const rows = block.rows || [];
    for (const row of rows) {
      if (row.isHeader) {
        drawRow(row.title, { fill: GROUP_BG, bold: true, span: true });
        continue;
      }
      const { subtotal, text } = lineCells(row);
      drawRow(text, { bold: subtotal });
    }
    if (!rows.some((row) => !row.isHeader)) drawRow('No entries recorded', { span: true });
  }

  const totals = section.totals || {};
  drawRow({
    description: 'Total',
    basis: '',
    estimated: amount(totals.estimated),
    colB: amount(totals.colB),
    colC: amount(totals.colC),
    balance: amount(totals.balance),
  }, { fill: HEADER_BG, bold: true });
  doc.moveDown(1);
}

/** A TC soa-report payload as an A4 landscape PDF. */
export async function renderTcSoaReportPdf(data) {
  const { doc, chunks } = createDocument(data.title);

  doc.font('Helvetica-Bold').fontSize(13).fillColor(BLUE).text(data.title, { align: 'center' });
  doc.moveDown(0.2);
  const subtitle = [
    data.vesselName,
    data.voyageNo ? `TC ${data.voyageNo}` : '',
    data.contractType,
    data.cpDate ? `CP ${data.cpDate}` : '',
    data.currency,
  ].filter(Boolean).join('  ·  ');
  doc.font('Helvetica').fontSize(9).fillColor(MUTED).text(subtitle, { align: 'center' });
  doc.moveDown(0.8);

  for (const section of SECTIONS) drawSection(doc, data[section.key] || {}, section);

  return finish(doc, chunks);
}

/** TC Voyage Cashflow (Consolidated Statement of Accounts) PDF for a nomination. */
export async function generateTcSoaReportPdf(comId) {
  const data = await getTcSoaReport(comId);
  const buffer = await renderTcSoaReportPdf(data);
  const stamp = new Date().toISOString().slice(0, 10);
  return {
    buffer,
    filename: `${safeFilename(data.voyageNo || `COM-${comId}`)}-Voyage-Cashflow-${stamp}.pdf`,
  };
}
