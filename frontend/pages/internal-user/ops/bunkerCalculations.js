/** Port of PHP bunker_calculation.php getCalculate (l.729-1240). */

export function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

export function round3(v) {
  return Number(num(v).toFixed(3));
}

/** PHP parseFloat of a field value ("180", "50.000", "") with isNaN → 0. */
function pf(v) {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

/** effectivePrice = supplyPrice + (addCost/qtyStemmed if qty>0); stemmedValue = effective*qty */
export function recomputeRow(row = {}) {
  const qty = num(row.qtyStemmed);
  const supply = num(row.supplyPrice);
  const addCost = num(row.addCost);
  const addPerMt = qty > 0 ? addCost / qty : 0;
  // PHP l.743-746: only the displayed price is toFixed(3); the stemmed value uses the unrounded price.
  const effectivePrice = supply + addPerMt;
  const stemmedValue = effectivePrice * qty;
  return {
    ...row,
    effectivePrice: effectivePrice.toFixed(3),
    stemmedValue: stemmedValue.toFixed(3),
  };
}

export function recomputeAllPortRows(ports = []) {
  return ports.map((port) => ({
    ...port,
    foRows: (port.foRows || []).map(recomputeRow),
    doRows: (port.doRows || []).map(recomputeRow),
  }));
}

function gradeName(lookups, side, bunkerId) {
  const list = side === 'fo' ? lookups?.foGrades : lookups?.doGrades;
  const found = (list || []).find((g) => String(g.id) === String(bunkerId));
  return found?.name || '';
}

function collectGradeIds(previousRows, ports, side) {
  const ids = new Set();
  for (const row of previousRows || []) {
    if (row?.bunkerId) ids.add(String(row.bunkerId));
  }
  for (const port of ports || []) {
    const rows = side === 'fo' ? port.foRows : port.doRows;
    for (const row of rows || []) {
      if (row?.bunkerId) ids.add(String(row.bunkerId));
    }
  }
  return [...ids];
}

function calDescLayers(calDesc) {
  return String(calDesc ?? '').split(',').map((part) => {
    const [qty, price] = part.split('*');
    return { qty: pf(qty), price: pf(price) };
  });
}

/**
 * PHP l.766-873: FIFO value of the ROB on board. Stems are walked last port → first and
 * last row → first; the first row with ROB > 0 fixes the ROB, then the previous voyage's
 * CAL_DESC layers cover what the stems do not.
 */
function sospForGrade(gradeStems, gradePrev) {
  let value = 0;
  let calDesc = '';
  let stemQty = 0;
  let stemAmt = 0;
  let rob = 0;
  let robStart = 0;
  let robFound = false;
  const addDesc = (part) => { calDesc = calDesc !== '' ? `${calDesc},${part}` : part; };

  for (let idx = gradeStems.length - 1; idx >= 0; idx -= 1) {
    const row = gradeStems[idx];
    const qty = pf(row.qtyStemmed).toFixed(3);
    const stemmedValue = pf(row.stemmedValue);
    const price = pf(row.effectivePrice).toFixed(3);
    if (!robFound && pf(row.robSosp) > 0) {
      rob = pf(row.robSosp);
      robStart = rob;
      robFound = true;
    }
    if (pf(rob) > 0 && pf(qty) > 0) {
      const rest = pf(rob) - pf(qty);
      if (rest > 0) {
        value += stemmedValue;
        addDesc(`${qty}*${price}`);
      } else {
        value += pf(price) * pf(rob);
        addDesc(`${rob}*${price}`);
      }
      rob = rest;
    }
    stemQty += pf(qty);
    stemAmt += stemmedValue;
  }

  let prevQty = 0;
  let prevAmt = 0;
  for (const prev of gradePrev) {
    prevQty = pf(prev.qty);
    prevAmt = pf(prev.value);
    for (const layer of calDescLayers(prev.calDesc)) {
      if (!(pf(rob) > 0)) continue;
      const qty = layer.qty.toFixed(3);
      const price = layer.price.toFixed(3);
      if (pf(rob) > pf(qty)) {
        value += pf(qty) * pf(price);
        addDesc(`${qty}*${price}`);
        rob = (pf(rob) - pf(qty)).toFixed(3);
      } else {
        value += pf(rob) * pf(price);
        addDesc(`${rob}*${price}`);
        rob = 0;
      }
    }
  }

  return {
    value,
    calDesc,
    // PHP l.859-860: consumed = stemmed − ROB + previous (qty); stemmed − ROB value + previous (value).
    consumedQty: stemQty - robStart + prevQty,
    consumedValue: stemAmt - value + prevAmt,
  };
}

/**
 * PHP l.877-998: owner consumption per owner-account stem row = previous SOSP + stem − ROB
 * at that row, chained row to row; the ROB value uses the same backward FIFO.
 */
function ownerConsumedForGrade(gradeStems, gradePrev) {
  let ownerQty = 0;
  let ownerAmt = 0;
  let hasOwnerRow = false;
  let prevSospQty = 0;
  let prevSospAmt = 0;

  gradeStems.forEach((row, idx) => {
    for (const prev of gradePrev) {
      if (prevSospQty === 0) {
        prevSospQty = pf(prev.qty);
        prevSospAmt = pf(prev.value);
      }
    }
    const robAtRow = pf(row.robSosp);
    let rob = robAtRow;
    let robAmt = 0;
    for (let back = idx; back >= 0; back -= 1) {
      const qty = pf(gradeStems[back].qtyStemmed);
      const stemmedValue = pf(gradeStems[back].stemmedValue);
      if (rob > 0 && qty > 0) {
        if (rob > qty) {
          robAmt += stemmedValue;
          rob -= qty;
        } else {
          // PHP l.925 multiplies the running ROB amount by the stemmed value; ported as-is.
          robAmt += robAmt * stemmedValue;
          rob = 0;
        }
      }
    }
    for (const prev of gradePrev) {
      for (const layer of calDescLayers(prev.calDesc)) {
        if (!(rob > 0)) continue;
        if (rob > layer.qty) {
          robAmt += layer.qty * layer.price;
          rob -= layer.qty;
        } else {
          robAmt += rob * layer.price;
          rob = 0;
        }
      }
    }
    if (String(row.accountOf || '').toLowerCase() === 'owner') {
      hasOwnerRow = true;
      ownerQty += prevSospQty + pf(row.qtyStemmed) - robAtRow;
      ownerAmt += prevSospAmt + pf(row.stemmedValue) - robAmt;
    }
    prevSospQty = robAtRow;
    prevSospAmt = robAmt;
  });

  return { hasOwnerRow, ownerQty, ownerAmt };
}

function rebuildSide(draft, side) {
  const previousRows = side === 'fo' ? draft.previousFo : draft.previousDo;
  const ports = draft.ports || [];
  const lookups = draft.lookups;
  const gradeIds = collectGradeIds(previousRows, ports, side);

  const sospResults = [];
  const consumedCharterer = [];
  const consumedOwner = [];

  for (const bunkerId of gradeIds) {
    const sameGrade = (row) => String(row?.bunkerId) === String(bunkerId);
    const gradePrev = (previousRows || []).filter(sameGrade);
    const gradeStems = ports
      .flatMap((port) => (side === 'fo' ? port.foRows : port.doRows) || [])
      .filter(sameGrade);
    const prev = gradePrev[0];
    const previousQty = num(prev?.qty);
    const previousValue = num(prev?.value);
    const name = prev?.name || gradeName(lookups, side, bunkerId) || `#${bunkerId}`;

    const sumStemQty = gradeStems.reduce((sum, row) => sum + num(row.qtyStemmed), 0);
    const hasRob = gradeStems.some((row) => num(row.robSosp) > 0);
    const hasActivity = previousQty > 0 || previousValue > 0 || sumStemQty > 0 || hasRob;
    if (!hasActivity) continue;

    const sosp = sospForGrade(gradeStems, gradePrev);
    sospResults.push({
      bunkerId,
      name,
      value: sosp.value.toFixed(3),
      calDesc: sosp.calDesc,
    });

    // PHP writes the charterer figure toFixed(3) before deducting the owner share.
    let consumedQty = round3(sosp.consumedQty);
    let consumedValue = round3(sosp.consumedValue);

    const owner = ownerConsumedForGrade(gradeStems, gradePrev);
    if (owner.hasOwnerRow) {
      consumedOwner.push({
        bunkerId,
        name,
        qty: owner.ownerQty.toFixed(3),
        value: owner.ownerAmt.toFixed(3),
      });
      // PHP l.993-994: charterer consumed less the owner consumption.
      consumedQty -= owner.ownerQty;
      consumedValue -= owner.ownerAmt;
    }

    consumedCharterer.push({
      bunkerId,
      name,
      qty: consumedQty.toFixed(3),
      value: consumedValue.toFixed(3),
    });
  }

  return { sospResults, consumedCharterer, consumedOwner };
}

/**
 * Always recompute effective/stemmed on rows, then rebuild SOSP + consumed tables.
 */
export function recomputeBunkerForm(draft = {}) {
  const ports = recomputeAllPortRows(draft.ports || []);
  const next = { ...draft, ports };
  const fo = rebuildSide(next, 'fo');
  const diesel = rebuildSide(next, 'do');

  return {
    ...next,
    sospResults: { fo: fo.sospResults, do: diesel.sospResults },
    consumedCharterer: { fo: fo.consumedCharterer, do: diesel.consumedCharterer },
    consumedOwner: { fo: fo.consumedOwner, do: diesel.consumedOwner },
  };
}
