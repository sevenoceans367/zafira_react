import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  calculateColumnMetrics,
  calculateFreightAdjustmentAmount,
} from './sensitivityAnalysisCalculations.js';

// Expected values are worked from Bainbridge Legacy internal-user/sopf/addestimate.php.

describe('sensitivity WS freight (SA-01)', () => {
  it('Qty × Flat × WS / 100 × Distance Leg / Total Distance (addestimate.php:5414)', () => {
    assert.equal(calculateFreightAdjustmentAmount(10000, 20, 100, 500, 1000), 100000);
  });

  it('is 0 without a total distance (NaN / Infinity → 0)', () => {
    assert.equal(calculateFreightAdjustmentAmount(10000, 20, 100, 500, 0), 0);
    assert.equal(calculateFreightAdjustmentAmount(10000, 20, 100, '', ''), 0);
  });

  it('column gross freight uses the distance ratio for min and overage', () => {
    const metrics = calculateColumnMetrics({
      freightAdjustments: [{
        minCargoQty: 10000,
        minFlatRate: 20,
        minWSRate: 100,
        minDisLeg: 500,
        minTotalDis: 1000,
        overageQty: 2000,
        overageFlatRate: 50,
        overageWSRate: 100,
        overageDisLeg: 1000,
        overageTotalDis: 1000,
      }],
    }, '2');
    assert.equal(metrics.adjustments[0].minAmt, 100000);
    assert.equal(metrics.adjustments[0].overageAmt, 100000);
    assert.equal(metrics.grossFreight, 200000);
  });
});

describe('sensitivity min → overage inputs (SA-02, SA-03)', () => {
  const source = readFileSync(new URL('./SensitivityAnalysisModal.jsx', import.meta.url), 'utf8');
  const body = (name) => {
    const start = source.indexOf(`const ${name} = `);
    assert.ok(start >= 0, `${name} not found`);
    return source.slice(start, source.indexOf('queueSave', start));
  };

  it('Min Flat Rate no longer overwrites Overage Flat Rate (addestimate.php:1356)', () => {
    assert.doesNotMatch(body('handleMinFlatRateChange'), /overage\w*\s*[:=]|calculateRatesFromFlatRate/);
  });

  it('Min WS no longer copies into Overage WS (addestimate.php:1357)', () => {
    assert.doesNotMatch(body('handleMinWSRateChange'), /overage\w*\s*[:=]|calculateRatesFromFlatRate/);
  });
});

describe('sensitivity Nett Daily Profit (SA-04)', () => {
  it('divides by 1 when total days is 0 (addestimate.php:6034-6035)', () => {
    const metrics = calculateColumnMetrics({ freight: 50000, qty: 1, hire: { totalDays: 0 } }, '3');
    assert.equal(metrics.profitLoss, 50000);
    assert.equal(metrics.nettDailyProfit, 50000);
  });

  it('divides by total days otherwise', () => {
    const metrics = calculateColumnMetrics({ freight: 50000, qty: 1, hire: { totalDays: 10 } }, '3');
    assert.equal(metrics.nettDailyProfit, 5000);
  });
});
