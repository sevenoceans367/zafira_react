import React from 'react';
import CollapsiblePanel from './CollapsiblePanel.jsx';
import { sanitizeFieldDecimal, ESTIMATE_DECIMAL_FIELDS } from './estimateInputSanitize.js';
import styles from './UpdateEstimatePage.module.css';

function formatResult(value, empty = false) {
  if (empty) return '—';
  const text = value == null || value === '' ? '0.00' : String(value);
  return text;
}

function Row({ label, value, accent, empty = false, sub = false }) {
  return (
    <div className={`${styles.rrow} ${sub ? styles.rrowSub : ''}`}>
      <span className={`${styles.rl} ${accent ? styles.resultAccent : ''}`}>{label}</span>
      <span className={`${styles.rv} ${styles.rvNotch} ${accent ? styles.rvHl : ''}`}>
        {formatResult(value, empty)}
      </span>
    </div>
  );
}

function parseBunkerPrice(value) {
  const n = parseFloat(String(value ?? '').replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function hasBunkerGradePrice(bunkerSummaryRows, grade) {
  const row = (bunkerSummaryRows || []).find((item) => item.grade === grade);
  return parseBunkerPrice(row?.price) > 0;
}

function hasAnyBunkerGradePrice(bunkerSummaryRows) {
  return (bunkerSummaryRows || []).some((row) => parseBunkerPrice(row.price) > 0);
}

function joinPenalty(penalty, perMt) {
  const left = penalty == null || penalty === '' ? '0.00' : String(penalty);
  const right = perMt == null || perMt === '' ? '0' : String(perMt);
  return `${left} / ${right}`;
}

function resultNum(value) {
  const n = parseFloat(String(value ?? '').replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
}

function round2Str(value) {
  return (Math.round(resultNum(value) * 100) / 100).toFixed(2);
}

export default function EstimateResultsPanels({
  form,
  bunkerSummaryRows = [],
  readOnly = false,
  complianceYear = new Date().getFullYear(),
  onFieldChange,
  onRecalc,
  round = true,
  /** VC-In worksheet: expense-oriented Freight Results labels + voy expense daily calc. */
  variant = '',
}) {
  const editable = !readOnly;
  // VC-in page (`variant`) or Dry + Contract Type “VC In” (fixtureTypeId 4)
  const isVcIn = variant === 'vc-in'
    || (String(form.fixtureTypeId ?? '') === '4' && Number(form.estimateType) === 3);

  const setField = (key, value) => {
    const next = ESTIMATE_DECIMAL_FIELDS.has(key)
      ? sanitizeFieldDecimal(key, value)
      : value;
    if (onRecalc) onRecalc(key, next);
    else onFieldChange?.(key, next);
  };

  const hsfoPriced = hasBunkerGradePrice(bunkerSummaryRows, 'HSFO');
  const vlsfoPriced = hasBunkerGradePrice(bunkerSummaryRows, 'VLSFO');
  const lsmgoPriced = hasBunkerGradePrice(bunkerSummaryRows, 'LSMGO');
  const showBunkerTotalCost = hasAnyBunkerGradePrice(bunkerSummaryRows);
  // A quantity row shows once the worksheet has a quantity for that grade; the cost still needs a price.
  const noQty = (value, priced) => !priced && !(resultNum(value) > 0);

  // VC-In: Total Voy Expense = demurrage + freight net of brokerage + ops without brokerage
  // + port + bunker. Revenue (Final Net Freight) is freight − address commission (PHP txtRevenue),
  // so brokerage is taken off it here; the total is the same as before that change.
  const vcInTotalVoyExpense = isVcIn
    ? round2Str(
      resultNum(form.demurrageRevenue)
      + resultNum(form.revenue) - resultNum(form.brokerageAmt)
      + Math.max(0, resultNum(form.operationalExpenses) - resultNum(form.brokerageAmt))
      + resultNum(form.totalPortCost)
      + resultNum(form.totalBunkerCost),
    )
    : '';
  const vcInDays = Math.max(resultNum(form.totalDays), 0);
  const vcInNetDailyVoyExpense = isVcIn
    ? round2Str(vcInDays > 0 ? resultNum(vcInTotalVoyExpense) / vcInDays : 0)
    : '';

  return (
    <>
      <CollapsiblePanel
        title="Freight Results"
        defaultOpen
        round={round}
        className={styles.panelInverse}
        bodyClassName={styles.freightResultsBody}
      >
        <div className={styles.rcardBody}>
          <Row
            label={isVcIn ? 'Demurrage Expense' : 'Demurrage Revenue'}
            value={form.demurrageRevenue}
          />
          <Row
            label={isVcIn ? (
              'Freight Expense'
            ) : (
              <>
                Revenue
                {' '}
                <span className={styles.rlMuted}>(Final Net Freight)</span>
              </>
            )}
            value={form.revenue}
          />
          <Row label="Operational Expenses" value={form.operationalExpenses} />
          <Row label="Port Expenses" value={form.totalPortCost} />
          <Row label="Bunker Expenses" value={form.totalBunkerCost} />
          <Row
            label={isVcIn ? 'Net Daily Voy Expense' : 'Net Daily TCE'}
            value={isVcIn ? vcInNetDailyVoyExpense : form.nettDailyTce}
            accent
          />
          <Row
            label={isVcIn ? 'Total Voy Expense' : 'Voyage Earnings'}
            value={isVcIn ? vcInTotalVoyExpense : form.voyageEarnings}
          />
          {isVcIn ? null : <Row label="Net Hireage" value={form.netHireage} />}
          {isVcIn ? null : <Row label="P&L" value={form.profitLoss} accent />}

          <div className={styles.distDaysGrid}>
            <div className={styles.distDaysCol}>
              <div>
                <span className={styles.distDaysLabel}>Laden Days</span>
                <span className={styles.distDaysValue}>{formatResult(form.ladenDays || '0.000')}</span>
              </div>
              <div>
                <span className={styles.distDaysLabel}>Ballast Days</span>
                <span className={styles.distDaysValue}>{formatResult(form.ballastDays || '0.000')}</span>
              </div>
              <div>
                <span className={styles.distDaysLabel}>Total Sea Days</span>
                <span className={styles.distDaysValue}>{formatResult(form.totalSeaDays || '0.000')}</span>
              </div>
              <div>
                <span className={styles.distDaysLabel}>Ttl Port Idle Days</span>
                <span className={styles.distDaysValue}>{formatResult(form.portIdleDays || '0.000')}</span>
              </div>
              <div>
                <span className={styles.distDaysLabel}>Ttl Portstay Days</span>
                <span className={styles.distDaysValue}>{formatResult(form.portStayDays || '0.000')}</span>
              </div>
              <div>
                <span className={styles.distDaysLabel}>Total Days</span>
                <span className={styles.distDaysValue}>{formatResult(form.totalDays || '0.00')}</span>
              </div>
            </div>
            <div className={styles.distDaysCol}>
              <div>
                <span className={styles.distDaysLabel}>Laden Dist</span>
                <span className={styles.distDaysValue}>{formatResult(form.ladenDist || '0.00')}</span>
              </div>
              <div>
                <span className={styles.distDaysLabel}>Ballast Dist</span>
                <span className={styles.distDaysValue}>{formatResult(form.ballastDist || '0.00')}</span>
              </div>
              <div>
                <span className={styles.distDaysLabel}>Total Dist</span>
                <span className={styles.distDaysValue}>{formatResult(form.totalDistance || '0.00')}</span>
              </div>
            </div>
          </div>
        </div>
      </CollapsiblePanel>

      <CollapsiblePanel title="Bunker Results" defaultOpen={false} round={round} className={styles.panelInverse}>
        <div className={styles.rcardBody}>
          <Row label="Total VLSFO (MT)" value={form.vlsfoMt} empty={noQty(form.vlsfoMt, vlsfoPriced)} />
          <Row label="Total HSFO (MT)" value={form.hsfoMt} empty={noQty(form.hsfoMt, hsfoPriced)} />
          <Row label="Total LSMGO (MT)" value={form.lsmgoMt} empty={noQty(form.lsmgoMt, lsmgoPriced)} />
          <Row label="EU ETS/Fuel EU VLSFO (MT)" value={form.etsVlsfoMt} empty={noQty(form.etsVlsfoMt, vlsfoPriced)} />
          <Row label="EU ETS/Fuel EU HSFO (MT)" value={form.etsHsfoMt} empty={noQty(form.etsHsfoMt, hsfoPriced)} />
          <Row label="EU ETS/Fuel EU LSMGO (MT)" value={form.etsLsmgoMt} empty={noQty(form.etsLsmgoMt, lsmgoPriced)} />
          <Row
            label="Total Cost"
            value={form.bunkerResultsCost}
            accent
            empty={!showBunkerTotalCost}
          />
        </div>
      </CollapsiblePanel>

      <CollapsiblePanel
        title="Compliance Results"
        defaultOpen={false}
        round={round}
        className={`${styles.panelInverse} ${styles.compliancePanel}`}
      >
        {editable ? (
          <div className={styles.complInputs}>
            <div className={styles.field}>
              <label htmlFor="co2Price">CO2 Price / MT</label>
              <input
                id="co2Price"
                value={form.co2Price || ''}
                readOnly={readOnly}
                placeholder="0.00"
                onChange={(e) => setField('co2Price', e.target.value)}
              />
            </div>
            <div className={styles.field}>
              <label htmlFor="euaPrice">EUA Price / MT</label>
              <input
                id="euaPrice"
                value={form.euaPrice || ''}
                readOnly={readOnly}
                placeholder="0.00"
                onChange={(e) => setField('euaPrice', e.target.value)}
              />
            </div>
          </div>
        ) : (
          <div className={styles.complInputs}>
            <Row label="CO2 Price / MT" value={form.co2Price || '0.00'} />
            <Row label="EUA Price / MT" value={form.euaPrice || '0.00'} />
          </div>
        )}

        <div className={`${styles.complBand} ${styles.complBandEts}`}>
          <div className={styles.complBandTitle}>EU ETS</div>
          <Row label="EEOI (gCO2 / tnm)" value={form.eeoi} />
          <Row label="CII (gCO2 / dwtnm)" value={form.cii} />
          <Row label="EEOI (CO2MT)" value={form.eeoiCo2} />
          <Row label="Total CO2 (MT)" value={form.co2mt} />
          <Row label="Total CO2 Cost" value={form.co2Cost} />
          <Row label={`EUA CO2 ${complianceYear} (MT)`} value={form.euaCo2mt} />
          <Row label={`EUA CO2 ${complianceYear} Cost`} value={form.euaCo2Usd} />
          {editable ? (
            <label className={styles.complToggle}>
              <span className={styles.complToggleSwitch}>
                <input
                  type="checkbox"
                  checked={!!form.euEtsAddToFreight}
                  onChange={(e) => setField('euEtsAddToFreight', e.target.checked)}
                />
                <span className={styles.complToggleSlider} aria-hidden />
              </span>
              Add to freight cost
            </label>
          ) : null}
        </div>

        <div className={`${styles.complBand} ${styles.complBandFueleu}`}>
          <div className={styles.complBandTitle}>Fuel EU</div>
          <Row label={`HSFO GHG Intensity ${complianceYear} (gCO2eq/MJ)`} value={form.hsfoIntensity} />
          <Row label={`Target ${complianceYear}`} value={form.hsfoTarget} />
          <Row label={`VLSFO GHG Intensity ${complianceYear} (gCO2eq/MJ)`} value={form.vlsfoIntensity} />
          <Row label={`Target ${complianceYear}`} value={form.vlsfoTarget} />
          <Row label={`LSMGO GHG Intensity ${complianceYear} (gCO2eq/MJ)`} value={form.lsmgoIntensity} />
          <Row label={`Target ${complianceYear}`} value={form.lsmgoTarget} />
          <Row label="HSFO Penalty / Per MT" value={joinPenalty(form.hsfoPenalty, form.hsfoPenaltyPerMt)} />
          <Row label="VLSFO Penalty / Per MT" value={joinPenalty(form.vlsfoPenalty, form.vlsfoPenaltyPerMt)} />
          <Row label="LSMGO Penalty / Per MT" value={joinPenalty(form.lsmgoPenalty, form.lsmgoPenaltyPerMt)} />
          <Row label="Total Carbon Cost" value={form.totalCarbonCost} accent />
          {editable ? (
            <label className={styles.complToggle}>
              <span className={styles.complToggleSwitch}>
                <input
                  type="checkbox"
                  checked={!!form.fuelEuAddToFreight}
                  onChange={(e) => setField('fuelEuAddToFreight', e.target.checked)}
                />
                <span className={styles.complToggleSlider} aria-hidden />
              </span>
              Add to freight cost
            </label>
          ) : null}
        </div>
      </CollapsiblePanel>
    </>
  );
}
