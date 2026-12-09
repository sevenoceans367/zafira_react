/**
 * Server-side PDFs for the TC Hire Statement:
 *   case 70  hire_invoice_pdfTC()                 -> generateTcHireStatementPdf(invoiceId)
 *   case 84  getTCProvisionalHireStatementPDF()   -> generateTcHireProvisionalPdf(comId, randomId)
 * Sections, labels and row order follow internal-user/dryout/allPdf.php; compared by field values, not pixels.
 */
import PDFDocument from 'pdfkit';
import {
  fmtDate,
  fmtDateTime,
  getTcHireStatementForPdf,
  getTcProvisionalForPdf,
  num,
  str,
} from './hireStatementTcDb.js';

const TEXT = '#000000';
const MM = 595.28 / 210;
const LEFT = 10 * MM;
const WIDTH = 190 * MM;
const BOTTOM = 270 * MM;

const clean = (value) => String(value).split(String.fromCharCode(13)).join('');
const money = (value) => Number(num(value)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usd = (value) => `$ ${money(value)}`;
const days5 = (value) => Number(num(value)).toLocaleString('en-US', { minimumFractionDigits: 5, maximumFractionDigits: 5 });

function safeFilename(input) {
  return String(input || 'Hire-Statement').replace(/[<>:"/\\|?*\u0000-\u001F]/g, '-');
}

function createDocument(title) {
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 30, right: 28, bottom: 30, left: 28 },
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

/** A row of cells laid out on the Legacy mm widths; `cells` = [{ text, width (mm), align }]. */
function row(doc, cells, { bold = false, size = 9 } = {}) {
  const y = doc.y;
  doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor(TEXT);
  let x = LEFT;
  let height = 0;
  for (const cell of cells) {
    const w = cell.width * MM;
    const text = cell.text == null ? '' : clean(cell.text);
    const h = text ? doc.heightOfString(text, { width: w - 4 }) : 0;
    height = Math.max(height, h);
    x += w;
  }
  if (y + height + 4 > BOTTOM + 20) {
    doc.addPage();
  }
  const top = doc.y;
  x = LEFT;
  for (const cell of cells) {
    const w = cell.width * MM;
    if (cell.text !== '' && cell.text != null) {
      doc.text(clean(cell.text), x + 2, top, { width: w - 4, align: cell.align || 'left' });
    }
    x += w;
  }
  doc.x = LEFT;
  doc.y = top + Math.max(height, 11) + 2;
}

const c = (text, width, align) => ({ text, width, align });

/** Table row on the No | Description | Due to Owners | Due to charterers grid (10, 106, 37, 37 mm). */
function tableRow(doc, no, description, left = '', right = '', opts = {}) {
  row(doc, [c(no, 10, 'center'), c(description, 106), c(left, 37, 'right'), c(right, 37, 'right')], opts);
}

function sumRow(doc, label, left, right, { bold = false } = {}) {
  row(doc, [c('', 80 - 10), c(label, 46), c(left, 37, 'right'), c(right, 37, 'right')], { bold });
}

function box(doc, top) {
  doc.rect(LEFT, top, WIDTH, Math.max(2, doc.y - top)).strokeColor('#000000').lineWidth(0.5).stroke();
}

function longDate(value) {
  const dmy = fmtDate(value);
  if (!dmy) return '';
  const [d, m, y] = dmy.split('-');
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return `${Number(d)} ${months[Number(m) - 1]} ${y}`;
}

function address(owner) {
  return [owner?.STREET_1, owner?.STREET_2, [owner?.CITY, owner?.COUNTRY, owner?.CITY_POSTAL_CODE].map(str).filter(Boolean).join(' ')]
    .map(str).filter(Boolean).join(', ');
}

function bankingBlock(doc, banking) {
  if (!banking) return;
  doc.moveDown(0.5);
  doc.font('Helvetica-Bold').fontSize(10).text('Banking Details', LEFT, doc.y);
  doc.font('Helvetica').fontSize(9);
  const lines = [];
  if (banking.kind === 'company') {
    const b = banking.bank;
    lines.push(['Beneficiary Name', b.NAME], ['Bank Address', b.ADDRESS], ['Account No', b.AC_NO], ['IBAN', b.IBAN_NO],
      ['Bank Name', b.BANK], ['Swift', b.BANK_SWIFT_CODE], ['IFSC', b.IFSC], ['Correspondent Bank', b.C_BANK_NAME]);
  } else if (banking.kind === 'vendor') {
    const b = banking.bank;
    lines.push(['Beneficiary Name', b.NAME], ['Bank Address', b.ADDRESS], ['Account No', b.ACCOUNTNO], ['IBAN', b.IBAN_NO],
      ['Bank Name', b.BANK_NAME], ['Swift', b.SWIFT_CODE], ['IFSC', b.IBAN_REMARKS], ['US Correspondent Bank', b.US_CORRES_BANK]);
  } else {
    doc.text(banking.text, LEFT, doc.y, { width: WIDTH });
    return;
  }
  for (const [label, value] of lines) {
    if (!str(value)) continue;
    row(doc, [c(label, 50), c(str(value), 140)]);
  }
}

/** Case 70. */
export async function renderTcHireStatementPdf(data) {
  const { row: m, estimate, owner } = data;
  const title = `Hire Statement ${str(m.INVOICE_NO)}`;
  const { doc, chunks } = createDocument(title);
  const type = str(m.INVOICE_TYPE);
  const toOwner = estimate.vendor;

  doc.font('Helvetica-Bold').fontSize(14).text(str(owner?.NAME), LEFT, doc.y, { width: WIDTH, align: 'center' });
  doc.font('Helvetica').fontSize(8).text(address(owner), { width: WIDTH, align: 'center' });
  doc.text([owner?.PHONE ? `Tel: ${owner.PHONE}` : '', owner?.FAX ? `Fax: ${owner.FAX}` : '', owner?.EMAILID ? `Email: ${owner.EMAILID}` : ''].filter(Boolean).join('   '), { width: WIDTH, align: 'center' });
  doc.moveDown(0.4);
  doc.font('Helvetica-Bold').fontSize(13).text(type === 'Credit' ? 'CREDIT NOTE' : 'STATEMENT OF ACCOUNT', { width: WIDTH, align: 'center' });
  doc.moveDown(0.4);

  let top = doc.y;
  doc.y += 3;
  row(doc, [c(`To : ${str(toOwner?.NAME)}${toOwner?.STREET_1 ? `, ${toOwner.STREET_1}` : ''}`, 120), c(`Invoice No. : ${str(m.INVOICE_NO)} (${type})`, 70)], { bold: true });
  row(doc, [c(`Vessel : ${estimate.vesselName}   CP Date : ${longDate(estimate.slave1.TC_CP_DATE)}`, 120), c(`SOA Date : ${fmtDate(m.INVOICE_DATE)}`, 70)]);
  box(doc, top);
  doc.moveDown(0.3);

  const periods = data.periods;
  const offDays = data.offhireRows.reduce((s, r) => s + num(r.days), 0);
  const utilised = periods.reduce((s, p) => s + num(p.utilisedDays), 0);
  top = doc.y;
  row(doc, [c('ON-HIRE DETAILS', 190)], { bold: true });
  row(doc, [c(`Delivery : ${estimate.deliveryPort}`, 70), c(`${periods[0]?.hireFrom || ''}  UTC`, 50, 'right'), c('Days On-hire : ', 35, 'right'), c(`${days5(utilised + offDays)} Days`, 35, 'right')]);
  row(doc, [c(`Re Delivery : ${estimate.redeliveryPort}`, 70), c(`${periods[periods.length - 1]?.hireTo || ''}  UTC`, 50, 'right'), c('Days Off-hire : ', 35, 'right'), c(`${days5(offDays)} Days`, 35, 'right')]);
  row(doc, [c(`Net Days On Hire : ${days5(utilised)} Days`, 190)], { bold: true });
  box(doc, top);
  doc.moveDown(0.3);

  top = doc.y;
  tableRow(doc, 'No', 'Description', 'Due to Owners', 'Due to charterers', { bold: true });
  let sumLeft = 0;
  let sumRight = 0;
  let line = 1;
  const head = (name) => tableRow(doc, line, name, '', '', { bold: true });
  const rateOf = new Map(estimate.periods.map((p) => [p.randomId, p]));
  let cvePerMonth = 0;
  let addPer = 0;
  let broPer = 0;

  head('Hire');
  for (const p of periods) {
    const est = rateOf.get(p.randomId) || {};
    cvePerMonth = est.cveMonth ?? cvePerMonth;
    addPer = est.addCommPer ?? addPer;
    broPer = est.broCommPer ?? broPer;
    tableRow(doc, '', `${p.utilisedDays} Days   X   $ ${money(est.rate)} Per Day`, usd(p.hireAmt));
    sumLeft += p.hireAmt;
  }
  line += 1;
  head('Ballast Bonus');
  if (Number(m.CHK_BALLAST_BONUS) === 1 && num(m.BALLAST_BONUS) > 0) {
    tableRow(doc, '', '', usd(m.BALLAST_BONUS));
    sumLeft += num(m.BALLAST_BONUS);
  }
  line += 1;
  head('Commission');
  if (num(m.ADD_COMM_AMT) > 0) {
    tableRow(doc, '', `Address         ${addPer} %`, '', `$ ${money(m.ADD_COMM_AMT)}`);
    sumRight += num(m.ADD_COMM_AMT);
  }
  if (num(m.BRO_COMM_AMT) > 0) {
    tableRow(doc, '', `Brokerage     ${broPer} %`, '', `$ ${money(m.BRO_COMM_AMT)}`);
    sumRight += num(m.BRO_COMM_AMT);
  }
  const bunkerBlock = (name, rows, enabled, side) => {
    line += 1;
    head(name);
    if (!enabled) return;
    let total = 0;
    for (const b of rows) {
      tableRow(doc, '', `${data.gradeName(b.bunkerId)}   ${b.qty} MT @ $ ${money(b.price)} Per MT = $ ${money(b.amount)}`);
      total += num(b.amount);
    }
    tableRow(doc, '', '', side === 'left' ? usd(total) : '', side === 'right' ? usd(total) : '');
    if (side === 'left') sumLeft += total;
    else sumRight += total;
  };
  bunkerBlock('Bunker on delivery', data.bunkerDelRows, Number(m.CHK_DELIVERY) === 1, 'left');
  bunkerBlock('Bunker on Re delivery', data.bunkerRedelRows, Number(m.CHK_REDELIVERY) === 1, 'right');
  // Off-Hire Bunker Cost groups slave51 by BUNKERID.
  const grouped = new Map();
  for (const r of data.offhireRows) {
    for (const b of r.bunkers) {
      const g = grouped.get(b.bunkerId) || { bunkerId: b.bunkerId, qty: 0, price: b.price, amount: 0 };
      g.qty += num(b.qty);
      g.amount += num(b.amount);
      grouped.set(b.bunkerId, g);
    }
  }
  bunkerBlock('Off-Hire Bunker Cost', [...grouped.values()].map((g) => ({ ...g, qty: Number(g.qty.toFixed(4)) })), Number(m.CHK_OFFHIRE) === 1, 'right');
  bunkerBlock('Bunker Over Consumption as per Weather Routing', data.bunkerOverRows, Number(m.CHK_OVERCONSP) === 1, 'right');
  line += 1;
  head('Cable/Victualing/Entertainment');
  if (num(m.CVE_AMT) > 0) {
    tableRow(doc, '', `$ ${cvePerMonth} PER MONTH OR PR          ${days5(utilised)} Days`, usd(m.CVE_AMT));
    sumLeft += num(m.CVE_AMT);
  }
  line += 1;
  head('Hold Cleaning');
  for (const r of data.holdRows.filter((x) => x.amount > 0)) {
    tableRow(doc, '', r.description, usd(r.amount));
    sumLeft += r.amount;
  }
  line += 1;
  head('On/Off hire survey');
  for (const r of data.surveyRows.filter((x) => x.amount > 0)) {
    if (r.chkOwnerAcc) {
      tableRow(doc, '', r.description, usd(r.amount));
      sumLeft += r.amount;
    } else {
      tableRow(doc, '', r.description, '', `$ ${money(r.amount)}`);
      sumRight += r.amount;
    }
  }
  const adjName = async (r) => `${str(r.vessel)}-${r.description}`;
  const nonPrev = (rows) => rows.filter((r) => r.amount > 0 && r.orcId !== 'PA0001');
  line += 1;
  head('Add Adjustment');
  for (const r of nonPrev(data.adjAddRows)) {
    tableRow(doc, '', await adjName(r), usd(r.amount));
    sumLeft += r.amount;
  }
  line += 1;
  head('Others');
  for (const r of data.addRows.filter((x) => x.amount > 0)) {
    tableRow(doc, '', r.description, usd(r.amount));
    sumLeft += r.amount;
  }
  line += 1;
  head('Less Adjustment');
  for (const r of nonPrev(data.adjSubRows)) {
    tableRow(doc, '', await adjName(r), '', `$ ${money(r.amount)}`);
    sumRight += r.amount;
  }
  line += 1;
  head('Others');
  for (const r of data.subRows.filter((x) => x.amount > 0)) {
    tableRow(doc, '', r.description, '', `$ ${money(r.amount)}`);
    sumRight += r.amount;
  }
  box(doc, top);
  doc.moveDown(0.3);

  sumRow(doc, 'Sum', usd(sumLeft), `$ ${money(sumRight)}`);
  sumRow(doc, 'Total Payable To Owners', '', `$ ${money(sumLeft - sumRight)}`);

  // Payments (PDF:27191): ORC recoveries, then earlier statements.
  line += 1;
  top = doc.y;
  head('Payments ');
  let received = 0;
  for (const r of data.recoveryRows) {
    row(doc, [c('', 10), c(r.description, 80), c(`$ ${money(r.amount)}`, 26, 'right')]);
    received += r.amount;
  }
  for (const p of data.previous) {
    row(doc, [c('', 10), c(`${p.invoiceNo} - ${p.invoiceDate}`, 80), c(`$ ${money(p.pAmt)}`, 26, 'right')]);
    received += p.pAmt;
  }
  row(doc, [c('', 90), c(usd(received), 26, 'right'), c('', 37), c(`$ ${money(received)}`, 37, 'right')], { bold: true });
  sumRight += received;
  box(doc, top);
  sumRow(doc, 'Total After Payment', usd(sumLeft), `$ ${money(sumRight)}`, { bold: true });

  const prevAdj = (rows) => rows.filter((r) => r.amount > 0 && r.orcId === 'PA0001');
  const prevAdd = prevAdj(data.adjAddRows);
  const prevSub = prevAdj(data.adjSubRows);
  const preAdd = prevAdd.reduce((s, r) => s + r.amount, 0);
  const preSub = prevSub.reduce((s, r) => s + r.amount, 0);
  sumRow(doc, 'Balance Due to (from) Owners', '', `$ ${money(m.BALANCE_TO_OWNER)}`);
  if (prevAdd.length || prevSub.length) {
    const fixtures = [...prevSub, ...prevAdd].map((r) => r.fixtureNo).join(', ');
    sumRow(doc, `Previous Adjustment (${fixtures})`, '', `$ ${money(preAdd - preSub)}`);
    sumRow(doc, 'Balance Due to (from) Owners(After Prev Adj)', '', `$ ${money(num(m.BALANCE_TO_OWNER) + preAdd - preSub)}`);
  }
  doc.font('Helvetica').fontSize(9).text('*E&OE', LEFT, doc.y);

  if (data.offhireRows.length) {
    doc.moveDown(0.6);
    doc.font('Helvetica-Bold').fontSize(13).text('STATEMENT OF OFF-HIRE', LEFT, doc.y, { width: WIDTH, align: 'center' });
    row(doc, [c('OFF-HIRE', 190)], { bold: true });
    let i = 0;
    let sumDays = 0;
    for (const r of data.offhireRows) {
      i += 1;
      row(doc, [c(`${i}.`, 10, 'center'), c(r.offFrom, 40, 'center'), c('To', 10, 'center'), c(r.offTo, 40, 'center'), c(`X ${r.percent} %    =   `, 25, 'right'), c(`${days5(r.days)} Days, ${r.reason}`, 65)]);
      sumDays += num(r.days);
    }
    row(doc, [c('', 10), c('TOTAL OFF-HIRE', 115), c(`${days5(sumDays)} Days`, 65)], { bold: true });
    const bunkerRows = data.offhireRows.flatMap((r) => r.bunkers.map((b) => ({ ...b, reason: r.reason })));
    if (bunkerRows.length) {
      doc.moveDown(0.4);
      row(doc, [c('BUNKER CONSUMPTION DURING OFF-HIRE', 190)], { bold: true });
      let n = 0;
      let ifo = 0;
      let mdo = 0;
      for (const b of bunkerRows) {
        n += 1;
        row(doc, [c(`${n}.`, 10, 'center'), c(`${data.gradeName(b.bunkerId)}     : `, 30), c(b.reason, 85), c(`${b.qty} MT`, 65)]);
        if (data.gradeType(b.bunkerId) === 'IFO') ifo += num(b.qty);
        if (data.gradeType(b.bunkerId) === 'MDO') mdo += num(b.qty);
      }
      const totals = [...grouped.values()].map((g) => `${data.gradeName(g.bunkerId)}  :  ${Number(g.qty.toFixed(4))} MT`).join('           ');
      row(doc, [c('', 10), c(`TOTAL OFF-HIRE BUNKER   ${totals}`, 180)], { bold: true });
      void ifo;
      void mdo;
    }
  }

  if (type !== 'PFHS') bankingBlock(doc, data.banking);
  doc.moveDown(0.5);
  doc.font('Helvetica').fontSize(9).text('* This is a system generated invoice and no signatures are required', LEFT, doc.y);

  return finish(doc, chunks);
}

export async function generateTcHireStatementPdf(invoiceId) {
  const data = await getTcHireStatementForPdf(invoiceId);
  return {
    buffer: await renderTcHireStatementPdf(data),
    filename: `${safeFilename(`Hire Statement ${str(data.row.INVOICE_NO)}`)}.pdf`,
  };
}

/** Case 84: aggregated over the statements of the trip. */
export async function renderTcHireProvisionalPdf(data) {
  const { estimate, owner, statements, latestRows: rows } = data;
  const { doc, chunks } = createDocument('Hire Provisional Statement');
  const currency = 'USD';

  doc.font('Helvetica-Bold').fontSize(14).text(str(owner?.NAME), LEFT, doc.y, { width: WIDTH, align: 'center' });
  doc.font('Helvetica').fontSize(8).text(address(owner), { width: WIDTH, align: 'center' });
  doc.text([owner?.PHONE ? `Tel: ${owner.PHONE}` : '', owner?.EMAILID ? `email: ${owner.EMAILID}` : ''].filter(Boolean).join('  '), { width: WIDTH, align: 'center' });
  doc.moveDown(0.5);
  doc.font('Helvetica-Bold').fontSize(12).text('Hire Provisional Statement', { width: WIDTH, align: 'center' });
  doc.moveDown(0.4);
  const two = (label, value, bold = false) => row(doc, [c(label, 120), c(value, 70, 'right')], { bold });
  row(doc, [c('Statement No.', 40), c('Provisional', 45), c(`Contract Ref. : ${estimate.cpNumber}`, 60), c(`CP Date ${estimate.cpDate}`, 45)], { bold: true });
  doc.moveDown(0.3);

  const latest = statements[statements.length - 1];
  const rateOf = new Map(estimate.periods.map((p) => [p.randomId, p]));
  for (const p of rows?.periods || []) {
    const est = rateOf.get(p.randomId) || {};
    two(`Period ${p.hireFrom} - ${p.hireTo}, Total ${p.utilisedDays} Days`, money(p.hireAmt), true);
    two(`Hire for ${p.utilisedDays} days at ${currency} ${est.rate ?? ''} per day`, '');
  }
  doc.moveDown(0.3);
  two('Additional:', '', true);
  const stored = rows;
  if (stored) {
    if (stored.ballast > 0) two('     Ballast Bonus', `(+) ${money(stored.ballast)}`);
    for (const r of stored.addRows.filter((x) => x.amount > 0)) two(`     ${r.description}`, `(+) ${money(r.amount)}`);
    if (stored.cveAmt > 0) two('     CVE     ', `(+) ${money(stored.cveAmt)}`);
  }
  if (rows && data.delBunkers.length && rows.deliveryChecked) {
    two('   Delivery Bunkers', '');
    for (const b of data.delBunkers) {
      row(doc, [c(`     ${data.gradeName.get(String(b.bunkerId)) || ''}`, 80), c(`${b.qty}(MT)`, 30, 'right'), c(money(b.price), 30, 'right'), c(`(+) ${money(b.amount)}`, 50, 'right')]);
    }
  }
  doc.moveDown(0.3);
  two('Less:', '', true);
  if (stored) {
    for (const r of stored.subRows.filter((x) => x.amount > 0)) two(`     ${r.description}`, `(-)${r.amount}`);
    if (stored.addComm > 0) two('     ADDRESS COMMISSION', `(-)${stored.addComm}`);
    if (stored.broComm > 0) two('     BROKERAGE COMMISSION', `(-)${stored.broComm}`);
    if (stored.offhireChecked && stored.offhireRows.length) {
      two('   Off-hire', '');
      let off = 0;
      for (const r of stored.offhireRows) {
        off += 1;
        two(`    ${off}. ${r.reason} (${r.days} Days)`, `(-) ${money(r.amount)}`);
        for (const b of r.bunkers) {
          row(doc, [c(`     ${data.gradeName.get(String(b.bunkerId)) || ''}`, 80), c(`${b.qty}(MT)`, 30, 'right'), c(money(b.price), 30, 'right'), c(`(-) ${money(b.amount)}`, 50, 'right')]);
        }
      }
    }
    if (stored.redeliveryChecked && data.redelBunkers.length) {
      two('   Re-Delivery Bunkers', '');
      for (const b of data.redelBunkers) {
        row(doc, [c(`     ${data.gradeName.get(String(b.bunkerId)) || ''}`, 80), c(`${b.qty}(MT)`, 30, 'right'), c(money(b.price), 30, 'right'), c(`(+) ${money(b.amount)}`, 50, 'right')]);
      }
    }
  }
  let m = 0;
  for (const s of statements.filter((x) => x.pAmt > 0)) {
    m += 1;
    two(`     ${m}. ${s.invoiceNo}`, money(s.pAmt));
  }
  doc.moveDown(0.4);
  if (latest) {
    two('Balance Due to (from) Owners', money(latest.balance), true);
    if (latest.exchangeRate && latest.exchangeRate !== 1) {
      two(`Exchange rate ${latest.exchangeRate} (${latest.currency})`, money(latest.balance * latest.exchangeRate));
    }
  }
  doc.moveDown(0.4);
  doc.font('Helvetica').fontSize(9).text('* This is a system generated invoice and no signatures are required', LEFT, doc.y);
  return finish(doc, chunks);
}

export async function generateTcHireProvisionalPdf(comId, randomId) {
  const data = await getTcProvisionalForPdf(comId, randomId);
  return { buffer: await renderTcHireProvisionalPdf(data), filename: 'Hire Provisional Statement.pdf' };
}
