import PDFDocument from 'pdfkit';
import { dbGetTcHireInvoiceForPdf, fmtDate, fmtDateTime, fx2, fx5, parseAmount, str } from './hireInvoiceTcDb.js';

/**
 * PDF 67 of Legacy allPdf.php (create_tc_hire_invoice_pdf): A4 portrait, the "Due to Owners / Due to
 * charterers" statement layout with the off-hire annex. Money is printed with a literal "$ " as Legacy does.
 */

const MM = 72 / 25.4;
const MARGIN = 10 * MM;
const BOTTOM = 297 * MM - 25 * MM;
const BLUE = '#1b77a6';

function money(value) {
  return `$ ${Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function days5(value) {
  return Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 5, maximumFractionDigits: 5 });
}

function plain(value) {
  return String(parseAmount(value));
}

function invoiceDateLong(value) {
  const text = fmtDate(value);
  if (!text) return '';
  const [d, m, y] = text.split('-');
  const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return `${d} ${names[Number(m) - 1]} ${y}`;
}

function cleanText(value) {
  return String(value ?? '').replace(/\u000d/g, '');
}

function safeFilename(input) {
  return String(input || 'Hire Invoice').replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-');
}

class Writer {
  constructor(doc, owner) {
    this.doc = doc;
    this.owner = owner || {};
    this.width = doc.page.width - 2 * MARGIN;
  }

  header() {
    const { doc } = this;
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#000');
    doc.text(str(this.owner.NAME), MARGIN, 14 * MM, { width: 60 * MM });
    doc.font('Helvetica-Bold').fontSize(17).fillColor('#000');
    doc.text('HIRE INVOICE', MARGIN, 18 * MM, { width: this.width, align: 'center' });
    doc.y = 29 * MM;
  }

  footer() {
    const { doc } = this;
    const o = this.owner;
    const y = doc.page.height - 22 * MM;
    doc.font('Helvetica-Bold').fontSize(10).fillColor(BLUE);
    doc.text(str(o.NAME), MARGIN, y, { width: this.width, align: 'center', lineBreak: false });
    doc.font('Helvetica').fontSize(9);
    doc.text(str(o.FOOTER_DETAILS), MARGIN, y + 13, { width: this.width, align: 'center', lineBreak: false });
    doc.text(`Tel: ${str(o.PHONE)} | Fax: ${str(o.FAX)}`, MARGIN, y + 23, { width: this.width, align: 'center', lineBreak: false });
    doc.text(`Email: ${str(o.EMAILID)} | Web: www.bainbridgenav.com`, MARGIN, y + 33, { width: this.width, align: 'center', lineBreak: false });
    doc.fillColor('#000');
  }

  newPage() {
    this.footer();
    this.doc.addPage();
    this.header();
  }

  ensure(height) {
    if (this.doc.y + height > BOTTOM) this.newPage();
  }

  /** One table row: cells = [{ text, w (mm), align, bold }]. */
  row(cells, { bold = false, border = false } = {}) {
    const { doc } = this;
    const prepared = cells.map((cell) => {
      const item = typeof cell === 'string' ? { text: cell } : cell;
      return { align: 'left', ...item, w: item.w * MM };
    });
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(10);
    const height = Math.max(
      ...prepared.map((c) => doc.heightOfString(cleanText(c.text), { width: c.w - 4 })),
      12,
    ) + 2;
    this.ensure(height);
    let x = MARGIN;
    const y = doc.y;
    for (const c of prepared) {
      doc.font(c.bold || bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(10);
      doc.text(cleanText(c.text), x + 2, y + 1, { width: c.w - 4, align: c.align });
      x += c.w;
    }
    doc.y = y + height;
    if (border) doc.rect(MARGIN, y, this.width, height).stroke();
    return y;
  }

  boxFrom(startY) {
    const { doc } = this;
    doc.rect(MARGIN, startY, this.width, doc.y - startY).stroke();
  }
}

function bunkerLines(w, rows, gradeName) {
  let total = 0;
  for (const r of rows) {
    w.row([
      { text: '', w: 10 },
      { text: gradeName(r.BUNKERID), w: 52 },
      { text: `${plain(r.BUNKER_QTY)} MT @ `, w: 30, align: 'right' },
      { text: `${money(r.BUNKER_PRICE)} Per MT = `, w: 39, align: 'right' },
      { text: money(r.BUNKER_AMT), w: 29, align: 'right' },
    ]);
    total += parseAmount(r.BUNKER_AMT);
  }
  return total;
}

export async function buildTcHireInvoicePdf(data) {
  const {
    row, ctx, owner, bank, payments, children, gradeName, vesselNames,
  } = data;
  const doc = new PDFDocument({
    size: 'A4', margins: { top: MARGIN, left: MARGIN, right: MARGIN, bottom: 0 }, bufferPages: false,
  });
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((resolve) => doc.on('end', resolve));
  const w = new Writer(doc, owner);
  w.header();
  doc.fillColor('#000');

  const isCredit = row.invoiceType === 'Credit';
  const invTitle = isCredit ? 'Credit Note' : 'Invoice';
  const raw = data.model;

  // To / Invoice No. / Vessel / CP Date / SOA Date
  const top = doc.y;
  w.row([
    { text: 'To        : ', w: 20 },
    { text: row.manualVendorName || `${str(ctx.charterer?.name)}, ${str(data.chartererStreet)}`, w: 100 },
    { text: 'Invoice No. : ', w: 35, align: 'right' },
    { text: `${row.invoiceNo} (${row.invoiceType})`, w: 35, align: 'right' },
  ]);
  doc.moveDown(0.1);
  w.row([
    { text: 'Vessel : ', w: 20 },
    { text: ctx.vesselName, w: 100 },
    { text: '', w: 35 },
    { text: '', w: 35 },
  ]);
  w.row([
    { text: 'CP Date', w: 20 },
    { text: ctx.cpDate ? invoiceDateLong(ctx.cpDate) : '', w: 100 },
    { text: 'SOA Date. : ', w: 35, align: 'right' },
    { text: `${invoiceDateLong(row.invoiceDate)} `, w: 35, align: 'right' },
  ]);
  w.boxFrom(top);
  doc.moveDown(0.3);

  // ON-HIRE DETAILS
  const salve = children.salve;
  const offDays = children.slave4.reduce((s, r) => s + parseAmount(r.OFF_DAYS), 0);
  const hireDaysSum = salve.reduce((s, r) => s + parseAmount(r.HIRE_DAYS), 0);
  const onHire = hireDaysSum + offDays;
  const firstFrom = salve.length ? fmtDateTime(salve[0].DEL_DATE) : '';
  const lastTo = salve.length ? fmtDateTime(salve[salve.length - 1].RE_DEL_DATE) : '';
  const detailsTop = doc.y;
  w.row([{ text: 'ON-HIRE DETAILS', w: 190 }], { bold: true });
  w.row([
    { text: `Delivery : ${ctx.delPort}`, w: 70 },
    { text: `${firstFrom}  UTC`, w: 50, align: 'right' },
    { text: 'Days On-hire : ', w: 35, align: 'right' },
    { text: `${days5(onHire)} Days `, w: 35, align: 'right' },
  ]);
  w.row([
    { text: `Re Delivery : ${ctx.redelPort}`, w: 70 },
    { text: `${lastTo}  UTC`, w: 50, align: 'right' },
    { text: 'Days Off-hire : ', w: 35, align: 'right' },
    { text: `${days5(offDays)} Days `, w: 35, align: 'right' },
  ]);
  doc.moveDown(0.2);
  w.row([{ text: `Net Days On Hire : ${fx5(onHire - offDays)} Days`, w: 190 }], { bold: true });
  w.boxFrom(detailsTop);

  // Statement table
  const tableTop = doc.y;
  const cols = (a, b, c, d) => [
    { text: a, w: 10, align: 'center' }, { text: b, w: 106 }, { text: c, w: 37, align: 'right' }, { text: d, w: 37, align: 'right' },
  ];
  w.row(cols('No', 'Description', 'Due to Owners', 'Due to charterers '), { bold: true });
  let left = 0;
  let right = 0;
  let line = 1;
  const heading = (title) => {
    w.row(cols(String(line), title, '', ''), { bold: true });
    line += 1;
  };
  const item = (desc, l, r) => w.row(cols('', desc, l == null ? '' : money(l), r == null ? '' : `${money(r)} `));

  // 1 Hire
  heading('Hire');
  const net = hireDaysSum;
  if (salve.length) {
    for (const s of salve) {
      item(`${plain(s.HIRE_DAYS)} Days   X   $ ${parseAmount(s.HIRE_RATE).toLocaleString('en-US', { minimumFractionDigits: 2 })} Per Day`, s.HIRE_AMT, null);
    }
  } else {
    item(`${plain(net)} Days   X   $ ${row.oldDailyHire.toLocaleString('en-US', { minimumFractionDigits: 2 })} Per Day`, raw.stored.totalHire, null);
  }
  left += raw.stored.totalHire;
  // 2 Ballast Bonus
  heading('Ballast Bonus');
  if (row.chkBallastBonus && ctx.ballastBonus > 0) {
    item('', ctx.ballastBonus, null);
    left += ctx.ballastBonus;
  }
  // 3 Commission
  heading('Commission');
  if (row.addrAmount > 0) {
    item(`Address         ${plain(row.addrPer)} %`, null, row.addrAmount);
    right += row.addrAmount;
  }
  if (row.broAmount > 0) {
    item(`Brokerage     ${plain(row.broPer)} %`, null, row.broAmount);
    right += row.broAmount;
  }
  // 4 / 5 delivery & re-delivery bunkers
  const bunkerRows = (identify) => children.slave2.filter((r) => String(r.IDENTIFY).toUpperCase() === identify);
  heading('Bunker on delivery');
  if (raw.chkDelivery) {
    const t = bunkerLines(w, bunkerRows('DEL'), gradeName);
    w.row(cols('', '', money(t), ''));
    left += t;
  }
  heading('Bunker on Re delivery');
  if (raw.chkRedelivery) {
    const t = bunkerLines(w, bunkerRows('REDEL'), gradeName);
    w.row(cols('', '', '', `${money(t)} `));
    right += t;
  }
  // 6 Off-hire bunker cost
  heading('Off-Hire Bunker Cost');
  if (raw.chkOffhire) {
    const groups = new Map();
    for (const b of children.slave41) {
      const key = String(b.BUNKERID);
      const g = groups.get(key) || { BUNKERID: b.BUNKERID, BUNKER_PRICE: b.BUNKER_PRICE, qty: 0, amt: 0 };
      g.qty += parseAmount(b.BUNKER_QTY);
      g.amt += parseAmount(b.BUNKER_AMT);
      groups.set(key, g);
    }
    let t = 0;
    for (const g of groups.values()) {
      bunkerLines(w, [{
        BUNKERID: g.BUNKERID, BUNKER_QTY: g.qty, BUNKER_PRICE: g.BUNKER_PRICE, BUNKER_AMT: g.amt,
      }], gradeName);
      t += g.amt;
    }
    w.row(cols('', '', '', `${money(t)} `));
    right += t;
  }
  // 7 Over consumption
  heading('Bunker Over Consumption as per Weather Routing');
  if (raw.chkOverconsp) {
    const t = bunkerLines(w, bunkerRows('OVERCONSP'), gradeName);
    w.row(cols('', '', '', `${money(t)} `));
    right += t;
  }
  // 8 CVE
  heading('Cable/Victualing/Entertainment');
  if (row.cveAmount > 0) {
    item(`${plain(row.cveMonth)} PER MONTH          ${plain(net)} Days`, row.cveAmount, null);
    left += row.cveAmount;
  }
  // 9 Hold cleaning
  heading('Hold Cleaning');
  for (const r of children.slave1.filter((x) => x.IDENTIFY === 'HOLD_CLEANING' && parseAmount(x.AMOUNT) > 0)) {
    item(str(r.DESCRIPTION), parseAmount(r.AMOUNT), null);
    left += parseAmount(r.AMOUNT);
  }
  // 10 survey
  heading('On/Off hire survey');
  for (const r of children.slave1.filter((x) => x.IDENTIFY === 'HIRE_SURVEY' && parseAmount(x.AMOUNT) > 0)) {
    if (Number(r.CHK_OWNER_ACC) === 1) {
      item(str(r.DESCRIPTION), parseAmount(r.AMOUNT), null);
      left += parseAmount(r.AMOUNT);
    } else {
      item(str(r.DESCRIPTION), null, parseAmount(r.AMOUNT));
      right += parseAmount(r.AMOUNT);
    }
  }
  // Others groups
  const adjDesc = (r) => `${vesselNames[str(r.VESSEL)] || ''}-${str(r.DESCRIPTION)}`;
  const adjGroup = (identify) => children.adj.filter(
    (a) => String(a.IDENTIFY).toUpperCase() === identify && parseAmount(a.AMOUNT) > 0 && str(a.ORC_ID) !== 'PA0001',
  );
  const lineGroup = (identify) => children.slave1.filter(
    (x) => String(x.IDENTIFY).toUpperCase() === identify && parseAmount(x.AMOUNT) > 0,
  );
  const others = (rows, descOf, side) => {
    if (!rows.length) return;
    heading('Others');
    for (const r of rows) {
      const amt = parseAmount(r.AMOUNT);
      if (side === 'left') { item(descOf(r), amt, null); left += amt; } else { item(descOf(r), null, amt); right += amt; }
    }
  };
  others(adjGroup('ADD'), adjDesc, 'left');
  others(lineGroup('ADD'), (r) => str(r.DESCRIPTION), 'left');
  others(adjGroup('SUB'), adjDesc, 'right');
  others(lineGroup('SUB'), (r) => str(r.DESCRIPTION), 'right');
  w.boxFrom(tableTop);

  // Sum, payments, balance
  const sumRow = (label, l, r, top = false) => {
    w.ensure(14);
    const y = doc.y;
    doc.font('Helvetica').fontSize(9);
    doc.text(label, 72 * MM + 2, y + 1, { width: 54 * MM - 4, lineBreak: false });
    doc.fontSize(10);
    doc.text(l, 126 * MM, y + 1, { width: 37 * MM - 2, align: 'right', lineBreak: false });
    doc.text(r, 163 * MM, y + 1, { width: 37 * MM - 2, align: 'right', lineBreak: false });
    if (top) doc.moveTo(72 * MM, y).lineTo(200 * MM, y).stroke();
    doc.y = y + 14;
  };
  doc.moveDown(0.3);
  sumRow('Sum', money(left), `${money(right)} `, true);
  sumRow('Total Payable To Owners', '', `${money(left - right)} `);
  if (payments.length) {
    heading('Payments ');
    let received = 0;
    for (const p of payments) {
      w.row(cols('', p.label, `${money(p.amount)} `, ''));
    }
    received = data.paymentsTotal;
    sumRow('', money(received), `${money(received)} `, true);
    right += received;
  }
  sumRow('Total After Payment', money(left), `${money(right)} `);
  sumRow('Balance Due to (from) Owners', '', `${money(left - right)} `);

  const pa = (identify) => children.adj.filter(
    (a) => String(a.IDENTIFY).toUpperCase() === identify && parseAmount(a.AMOUNT) > 0 && str(a.ORC_ID) === 'PA0001',
  );
  const preSub = pa('SUB').reduce((s, a) => s + parseAmount(a.AMOUNT), 0);
  const preAdd = pa('ADD').reduce((s, a) => s + parseAmount(a.AMOUNT), 0);
  if (preAdd || preSub) {
    const fixtures = [...pa('SUB'), ...pa('ADD')].map((a) => str(a.FIXTURE_NO));
    sumRow(`Previous Adjustment (${fixtures.join(',')})`, '', `${money(preAdd - preSub)} `);
    sumRow('Balance Due to (from) Owners(After Prev Adj)', '', `${money(left - right + preAdd - preSub)} `);
  }
  right += left - right;
  sumRow('', money(left), `${money(right)} `, true);
  doc.font('Helvetica').fontSize(10).text('*E&OE', MARGIN, doc.y + 2);

  // Off-hire annex
  if (children.slave4.length) {
    w.newPage();
    const top2 = doc.y;
    w.row([{ text: 'STATEMENT OF OFF-HIRE', w: 190, align: 'center' }], { bold: true });
    w.row([{ text: 'OFF-HIRE', w: 190 }], { bold: true });
    let sumDays = 0;
    children.slave4.forEach((r, i) => {
      w.row([
        { text: `${i + 1}.`, w: 8 },
        { text: fmtDateTime(r.OFF_FROM), w: 32 },
        { text: 'To', w: 8 },
        { text: fmtDateTime(r.OFF_TO), w: 32 },
        { text: `X ${plain(r.OFF_HIRE_PERCENT)} %    =   `, w: 32, align: 'right' },
        { text: `${days5(r.OFF_DAYS)} Days, ${str(r.OFF_REASON)}`, w: 78 },
      ]);
      sumDays += parseAmount(r.OFF_DAYS);
    });
    w.row([{ text: '', w: 8 }, { text: 'TOTAL OFF-HIRE', w: 72 }, { text: `${days5(sumDays)} Days`, w: 110 }], { bold: true });
    w.boxFrom(top2);
    if (children.slave41.length) {
      doc.moveDown(0.5);
      const top3 = doc.y;
      w.row([{ text: 'BUNKER CONSUMPTION DURING OFF-HIRE', w: 190, align: 'center' }], { bold: true });
      children.slave41.forEach((b, i) => {
        const reason = str(children.slave4.find((s) => String(s.INVOICE_SLAVE4ID) === String(b.INVOICE_SLAVE4ID))?.OFF_REASON);
        w.row([
          { text: `${i + 1}.`, w: 8 },
          { text: `${gradeName(b.BUNKERID)}     : `, w: 60 },
          { text: reason, w: 80 },
          { text: `${plain(b.BUNKER_QTY)} MT`, w: 42, align: 'right' },
        ]);
      });
      const totals = new Map();
      for (const b of children.slave41) {
        totals.set(String(b.BUNKERID), (totals.get(String(b.BUNKERID)) || 0) + parseAmount(b.BUNKER_QTY));
      }
      const text = [...totals.entries()].map(([id, qty]) => `           ${gradeName(id)}  :  ${plain(qty)} MT`).join('');
      w.row([{ text: '', w: 8 }, { text: `TOTAL OFF-HIRE BUNKER   ${text}`, w: 182 }], { bold: true });
      w.boxFrom(top3);
    }
    doc.font('Helvetica').fontSize(10).text('*E&OE ', MARGIN, doc.y + 4);
  }

  // Banking details
  doc.moveDown(0.5);
  w.ensure(110);
  doc.font('Helvetica-Bold').fontSize(10).text('Banking Details', MARGIN, doc.y);
  for (const [label, value] of bank?.rows || []) {
    w.row([{ text: `${label}: ${str(value)}`, w: 190 }]);
  }
  doc.font('Helvetica').fontSize(10).text(`* This is a system generated ${invTitle.toLowerCase()} and no signatures are required`, MARGIN, doc.y + 4);
  w.footer();
  doc.end();
  await done;
  const today = fmtDate(new Date());
  return {
    buffer: Buffer.concat(chunks),
    filename: `${safeFilename(`Hire ${invTitle} TC (${ctx.vesselName}) ${today}`)}.pdf`,
  };
}

export async function generateTcHireInvoicePdf(invoiceId) {
  const data = await dbGetTcHireInvoiceForPdf(invoiceId);
  // Legacy: total of earlier invoices' P_AMT (not the per-receipt lines).
  data.paymentsTotal = fx2(data.earlierPAmt);
  return buildTcHireInvoicePdf(data);
}
