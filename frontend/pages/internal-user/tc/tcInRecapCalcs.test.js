import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_TC_IN_PERIOD,
  normalizeTcInTerms,
  syncPeriodOneToLegacy,
  calcTcInGrossHireExpense,
  calcTcInFinalHireage,
  buildTcInRecapDraft,
  hasSavedTcInRecap,
  hasTcInRecapSignal,
  isRetainedTcInRecap,
  resolveLoadedTcInRecapSource,
  shouldIncludeTcInInPayload,
  resolveNetHireInExpenseForContract,
  TC_IN_RECAP_SOURCE,
  resolveHireRow,
  resolveXRate,
  syncRedeliveryFromDelivery,
  applyTcInCveMonthToHires,
  applyTcInTermsToHires,
  withResolvedTcInExtensions,
} from './tcInRecapCalcs.js';
import { computeTcInFinalHireage } from '../../../../backend/src/services/tcEstimateMappers.js';
import { calcTcTotals, mergeTcCalcForSave, withMidnightTime } from '../../../services/tcEstimates.js';

/** Mimic patchTerms: prior normalized terms + explicit primary clear. */
function clearPrimary(priorTerms, key, empty = '') {
  return normalizeTcInTerms({ ...priorTerms, [key]: empty });
}

const LEGACY_ONLY_TERMS = {
  ilohc: '5000',
  adComm: '2.5',
  brokerage: '1.25',
  delPort: 'Singapore',
  reDelPort: 'Mundra',
  brokeragePaidBy: 'Owner',
};

const HIRE_10x22000 = [{ voyageDays: '10', dailyHire: '22000', hireage: '220000' }];

describe('normalizeTcInTerms clear aliases', () => {
  it('keeps ILOHC empty when clearing primary while alias still has a value', () => {
    const prior = normalizeTcInTerms({ ilohcUsd: '5000' });
    assert.equal(prior.ilohcUsd, '5000');
    assert.equal(prior.ilohc, '5000');

    const cleared = clearPrimary(prior, 'ilohcUsd');
    assert.equal(cleared.ilohcUsd, '');
    assert.equal(cleared.ilohc, '');
  });

  it('keeps AD Comm empty when clearing primary while alias still has a value', () => {
    const prior = normalizeTcInTerms({ addComm: '2.5' });
    assert.equal(prior.addComm, '2.5');
    assert.equal(prior.adComm, '2.5');

    const cleared = clearPrimary(prior, 'addComm');
    assert.equal(cleared.addComm, '');
    assert.equal(cleared.adComm, '');
  });

  it('keeps Brokerage empty when clearing primary while alias still has a value', () => {
    const prior = normalizeTcInTerms({ brokerComm: '1.25' });
    const cleared = clearPrimary(prior, 'brokerComm');
    assert.equal(cleared.brokerComm, '');
    assert.equal(cleared.brokerage, '');
  });

  it('keeps Brokerage Paid By empty when clearing primary while alias still has a value', () => {
    const prior = normalizeTcInTerms({ broCommPayable: 'Owner' });
    const cleared = clearPrimary(prior, 'broCommPayable');
    assert.equal(cleared.broCommPayable, '');
    assert.equal(cleared.brokeragePaidBy, '');
  });

  it('keeps delivery / redelivery ports empty when clearing primary while alias still has a value', () => {
    const prior = normalizeTcInTerms({
      delRangePort: 'Singapore',
      reDelRange: 'Mundra',
    });
    const clearedDel = clearPrimary(prior, 'delRangePort');
    assert.equal(clearedDel.delRangePort, '');
    assert.equal(clearedDel.delPort, '');

    const clearedRe = clearPrimary(prior, 'reDelRange');
    assert.equal(clearedRe.reDelRange, '');
    assert.equal(clearedRe.reDelPort, '');
  });

  it('still reads legacy-only aliases when primary is absent', () => {
    assert.equal(normalizeTcInTerms({ ilohc: '900' }).ilohcUsd, '900');
    assert.equal(normalizeTcInTerms({ adComm: '3' }).addComm, '3');
    assert.equal(normalizeTcInTerms({ brokerage: '1' }).brokerComm, '1');
    assert.equal(normalizeTcInTerms({ delPort: 'Rotterdam' }).delRangePort, 'Rotterdam');
  });

  it('keeps currency default USD and exchangeRate default 1', () => {
    const blank = normalizeTcInTerms({});
    assert.equal(blank.exchangeCurrency, 'USD');
    assert.equal(blank.hireCurrency, 'USD');
    assert.equal(blank.exchangeRate, '1');
    assert.equal(blank.xrate, '1');

    // Prior truthy currency fallback: empty primary still yields hireCurrency.
    const eur = normalizeTcInTerms({ exchangeCurrency: '', hireCurrency: 'EUR' });
    assert.equal(eur.exchangeCurrency, 'EUR');
    assert.equal(eur.hireCurrency, 'EUR');
  });
});

describe('syncPeriodOneToLegacy clear aliases', () => {
  it('does not restore cleared ILOHC or ballastBonus from draft-level leftovers', () => {
    const terms = normalizeTcInTerms({
      ...EMPTY_TC_IN_PERIOD.terms,
      ilohcUsd: '5000',
      ballastBonus: '1000',
    });
    const withValues = syncPeriodOneToLegacy({
      ilohc: '5000',
      ballastBonus: '1000',
      periods: [{ ...EMPTY_TC_IN_PERIOD, terms }],
    });
    assert.equal(withValues.ilohc, '5000');
    assert.equal(withValues.ballastBonus, '1000');

    const clearedTerms = normalizeTcInTerms({
      ...terms,
      ilohcUsd: '',
      ballastBonus: '',
    });
    const cleared = syncPeriodOneToLegacy({
      ...withValues,
      periods: [{ ...EMPTY_TC_IN_PERIOD, terms: clearedTerms }],
      // stale draft leftovers that used to win via ||
      ilohc: '5000',
      ballastBonus: '1000',
    });
    assert.equal(cleared.ilohc, '');
    assert.equal(cleared.ballastBonus, '');
    assert.equal(cleared.terms.ilohcUsd, '');
    assert.equal(cleared.deliveryPort, cleared.terms.delRangePort);
  });

  it('drops ILOHC from hire payable when the field is cleared', () => {
    const hires = [{ voyageDays: '10', dailyHire: '22000', hireage: '220000' }];
    const withIlohc = syncPeriodOneToLegacy({
      periods: [{
        ...EMPTY_TC_IN_PERIOD,
        terms: normalizeTcInTerms({ ilohcUsd: '5000' }),
        hires,
        offHires: [],
      }],
    });
    assert.equal(calcTcInGrossHireExpense(withIlohc).totalHirePayable, '225000.00');

    const cleared = syncPeriodOneToLegacy({
      ...withIlohc,
      ilohc: '5000',
      periods: [{
        ...withIlohc.periods[0],
        terms: normalizeTcInTerms({ ...withIlohc.terms, ilohcUsd: '' }),
        hires,
        offHires: [],
      }],
    });
    assert.equal(cleared.ilohc, '');
    assert.equal(calcTcInGrossHireExpense(cleared).totalHirePayable, '220000.00');
  });
});

describe('legacy snapshot hydration and partial periods', () => {
  it('preserves alias-only saved period terms on buildTcInRecapDraft reopen', () => {
    const draft = buildTcInRecapDraft({}, {
      recapVersion: 1,
      periods: [{
        terms: { ...LEGACY_ONLY_TERMS },
        hires: HIRE_10x22000,
        offHires: [],
      }],
    });
    assert.equal(draft.terms.ilohcUsd, '5000');
    assert.equal(draft.terms.ilohc, '5000');
    assert.equal(draft.terms.addComm, '2.5');
    assert.equal(draft.terms.adComm, '2.5');
    assert.equal(draft.terms.brokerComm, '1.25');
    assert.equal(draft.terms.delRangePort, 'Singapore');
    assert.equal(draft.terms.reDelRange, 'Mundra');
    assert.equal(draft.terms.broCommPayable, 'Owner');
    assert.equal(draft.ilohc, '5000');
    assert.equal(calcTcInGrossHireExpense(draft).totalHirePayable, '216750.00');
    assert.equal(calcTcInFinalHireage(draft).finalHireage, '216750.00');
  });

  it('preserves alias-only flat saved terms when periods are absent', () => {
    const draft = buildTcInRecapDraft({}, {
      recapVersion: 1,
      terms: { ...LEGACY_ONLY_TERMS },
      hires: HIRE_10x22000,
      offHires: [],
    });
    assert.equal(draft.terms.ilohcUsd, '5000');
    assert.equal(draft.ilohc, '5000');
    assert.equal(draft.terms.addComm, '2.5');
    assert.equal(draft.deliveryPort, 'Singapore');
    assert.equal(draft.redeliveryPort, 'Mundra');
    assert.equal(calcTcInGrossHireExpense(draft).totalHirePayable, '216750.00');
    assert.equal(calcTcInFinalHireage(draft).finalHireage, '216750.00');
  });

  it('falls back to draft-level values when period omits ILOHC/ports/ballast', () => {
    const synced = syncPeriodOneToLegacy({
      ilohc: '5000',
      ballastBonus: '1000',
      deliveryPort: 'Singapore',
      redeliveryPort: 'Mundra',
      periods: [{
        ...EMPTY_TC_IN_PERIOD,
        terms: {},
        hires: HIRE_10x22000,
        offHires: [],
      }],
    });
    assert.equal(synced.ilohc, '5000');
    assert.equal(synced.ballastBonus, '1000');
    assert.equal(synced.deliveryPort, 'Singapore');
    assert.equal(synced.redeliveryPort, 'Mundra');
    assert.equal(calcTcInGrossHireExpense(synced).totalHirePayable, '225000.00');
  });

  it('buildTcInRecapDraft preserves draft-level values for partial period terms {}', () => {
    const draft = buildTcInRecapDraft({}, {
      recapVersion: 1,
      ilohc: '5000',
      ballastBonus: '1000',
      deliveryPort: 'Singapore',
      redeliveryPort: 'Mundra',
      periods: [{
        terms: {},
        hires: HIRE_10x22000,
        offHires: [],
      }],
    });
    assert.equal(draft.ilohc, '5000');
    assert.equal(draft.ballastBonus, '1000');
    assert.equal(draft.deliveryPort, 'Singapore');
    assert.equal(draft.redeliveryPort, 'Mundra');
    assert.equal(draft.terms.ilohcUsd, '5000');
    assert.equal(calcTcInGrossHireExpense(draft).totalHirePayable, '226000.00');
    assert.equal(calcTcInFinalHireage(draft).finalHireage, '226000.00');
  });

  it('buildTcInRecapDraft preserves draft-level values for flat empty terms {}', () => {
    const draft = buildTcInRecapDraft({}, {
      recapVersion: 1,
      ilohc: '5000',
      ballastBonus: '1000',
      deliveryPort: 'Singapore',
      redeliveryPort: 'Mundra',
      terms: {},
      hires: HIRE_10x22000,
      offHires: [],
    });
    assert.equal(draft.ilohc, '5000');
    assert.equal(draft.ballastBonus, '1000');
    assert.equal(draft.deliveryPort, 'Singapore');
    assert.equal(draft.redeliveryPort, 'Mundra');
    assert.equal(calcTcInGrossHireExpense(draft).totalHirePayable, '226000.00');
    assert.equal(calcTcInFinalHireage(draft).finalHireage, '226000.00');
  });

  it('keeps explicit clears empty without resurrecting draft leftovers', () => {
    const synced = syncPeriodOneToLegacy({
      ilohc: '5000',
      ballastBonus: '1000',
      deliveryPort: 'Singapore',
      redeliveryPort: 'Mundra',
      periods: [{
        ...EMPTY_TC_IN_PERIOD,
        terms: {
          ilohcUsd: '',
          ballastBonus: '',
          delRangePort: '',
          reDelRange: '',
        },
        hires: HIRE_10x22000,
        offHires: [],
      }],
    });
    assert.equal(synced.ilohc, '');
    assert.equal(synced.ballastBonus, '');
    assert.equal(synced.deliveryPort, '');
    assert.equal(synced.redeliveryPort, '');
    assert.equal(calcTcInGrossHireExpense(synced).totalHirePayable, '220000.00');
  });

  it('buildTcInRecapDraft keeps explicit clears empty vs absent draft leftovers', () => {
    const draft = buildTcInRecapDraft({}, {
      recapVersion: 1,
      ilohc: '5000',
      ballastBonus: '1000',
      deliveryPort: 'Singapore',
      redeliveryPort: 'Mundra',
      periods: [{
        terms: {
          ilohcUsd: '',
          ballastBonus: '',
          delRangePort: '',
          reDelRange: '',
        },
        hires: HIRE_10x22000,
        offHires: [],
      }],
    });
    assert.equal(draft.ilohc, '');
    assert.equal(draft.ballastBonus, '');
    assert.equal(draft.deliveryPort, '');
    assert.equal(draft.redeliveryPort, '');
    assert.equal(calcTcInGrossHireExpense(draft).totalHirePayable, '220000.00');
    assert.equal(calcTcInFinalHireage(draft).finalHireage, '220000.00');
  });

  it('preserves numeric zero ILOHC through normalize and sync', () => {
    const asNumber = normalizeTcInTerms({ ilohcUsd: 0 });
    assert.equal(asNumber.ilohcUsd, 0);
    assert.equal(asNumber.ilohc, 0);

    const asString = normalizeTcInTerms({ ilohcUsd: '0' });
    assert.equal(asString.ilohcUsd, '0');
    assert.equal(asString.ilohc, '0');

    const synced = syncPeriodOneToLegacy({
      ilohc: '5000',
      periods: [{
        ...EMPTY_TC_IN_PERIOD,
        terms: { ilohcUsd: 0 },
        hires: HIRE_10x22000,
        offHires: [],
      }],
    });
    assert.equal(synced.ilohc, 0);
    assert.equal(calcTcInGrossHireExpense(synced).totalHirePayable, '220000.00');
    assert.equal(calcTcInFinalHireage(synced).finalHireage, '220000.00');
  });

  it('reopening a cleared saved recap keeps ILOHC empty and hireage without ILOHC', () => {
    const saved = {
      recapVersion: 1,
      periods: [{
        terms: {
          ilohcUsd: '',
          ilohc: '',
          addComm: '',
          adComm: '',
        },
        hires: HIRE_10x22000,
        offHires: [],
      }],
      ilohc: '',
    };
    const draft = buildTcInRecapDraft({}, saved);
    assert.equal(draft.terms.ilohcUsd, '');
    assert.equal(draft.ilohc, '');
    assert.equal(calcTcInGrossHireExpense(draft).totalHirePayable, '220000.00');
    assert.equal(calcTcInFinalHireage(draft).finalHireage, '220000.00');
  });
});

const TWO_LEG_PARENT = {
  laycanFrom: '01-11-2026 00:00',
  laycanTo: '05-11-2026 00:00',
  delDate: '10-11-2026 08:00',
  reDelDate: '20-11-2026 18:00',
  durFixPer: '10.4167',
  hireFixPer: '21500',
  addComm: '2.5',
  hirePeriods: [
    {
      delDate: '10-11-2026 08:00',
      reDelDate: '20-11-2026 18:00',
      days: '10.4167',
      hireRate: '21500',
    },
    {
      delDate: '21-11-2026 00:00',
      reDelDate: '30-11-2026 12:00',
      days: '9.5',
      hireRate: '22000',
    },
  ],
};

/** Mimic fixture emptyTcIn(detail) — can copy parent dates + Hire ($/day). */
function syntheticEmptyTcIn(detail = {}) {
  return {
    recapSource: TC_IN_RECAP_SOURCE.SYNTHETIC,
    hires: [{
      deliveryDate: detail.delDate || '',
      redeliveryDate: detail.reDelDate || '',
      dailyHire: detail.hireFixPer || '',
      voyageDays: detail.durFixPer || '',
    }],
  };
}

describe('TC In Hire Recap provenance and date seeding', () => {
  it('treats synthetic emptyTcIn as not retained even when dates/hire are populated', () => {
    const synthetic = syntheticEmptyTcIn(TWO_LEG_PARENT);
    assert.equal(isRetainedTcInRecap(synthetic), false);
    assert.equal(shouldIncludeTcInInPayload(synthetic), false);
    assert.equal(resolveLoadedTcInRecapSource(synthetic), TC_IN_RECAP_SOURCE.SYNTHETIC);
  });

  it('seeds laycan + all trip legs with blank Hire on fresh/no-recap open', () => {
    const draft = buildTcInRecapDraft(TWO_LEG_PARENT, null);
    assert.equal(draft.terms.laycanFrom, '01-11-2026 00:00');
    assert.equal(draft.terms.laycanTo, '05-11-2026 00:00');
    assert.equal(draft.periods[0].terms.laycanFrom, '01-11-2026 00:00');
    assert.equal(draft.hires.length, 2);
    assert.equal(draft.hires[0].deliveryDate, '10-11-2026 08:00');
    assert.equal(draft.hires[0].redeliveryDate, '20-11-2026 18:00');
    assert.equal(draft.hires[1].deliveryDate, '21-11-2026 00:00');
    assert.equal(draft.hires[1].redeliveryDate, '30-11-2026 12:00');
    assert.equal(draft.hires[0].dailyHire, '');
    assert.equal(draft.hires[1].dailyHire, '');
    assert.ok(Number(draft.hires[0].voyageDays) > 0);
    assert.ok(Number(draft.hires[1].voyageDays) > 0);
  });

  it('ignores synthetic emptyTcIn placeholder so two parent legs are not erased', () => {
    const draft = buildTcInRecapDraft(TWO_LEG_PARENT, syntheticEmptyTcIn(TWO_LEG_PARENT));
    assert.equal(draft.hires.length, 2);
    assert.equal(draft.hires[0].deliveryDate, '10-11-2026 08:00');
    assert.equal(draft.hires[1].deliveryDate, '21-11-2026 00:00');
    assert.equal(draft.hires[0].dailyHire, '');
    assert.equal(draft.terms.laycanFrom, '01-11-2026 00:00');
  });

  it('preserves applied snapshot dates, hire, and deliberate clears on reopen', () => {
    const saved = {
      recapSource: TC_IN_RECAP_SOURCE.SNAPSHOT,
      recapProvenance: 'edited',
      recapVersion: 1,
      terms: {
        laycanFrom: '02-11-2026 00:00',
        laycanTo: '',
      },
      periods: [{
        terms: {
          laycanFrom: '02-11-2026 00:00',
          laycanTo: '',
        },
        hires: [{
          deliveryDate: '12-11-2026 08:00',
          redeliveryDate: '18-11-2026 18:00',
          voyageDays: '6.4167',
          dailyHire: '19000',
          hireage: '121917.30',
        }],
        offHires: [],
      }],
      hires: [{
        deliveryDate: '12-11-2026 08:00',
        redeliveryDate: '18-11-2026 18:00',
        voyageDays: '6.4167',
        dailyHire: '19000',
        hireage: '121917.30',
      }],
    };
    const draft = buildTcInRecapDraft(TWO_LEG_PARENT, saved);
    assert.equal(draft.terms.laycanFrom, '02-11-2026 00:00');
    assert.equal(draft.terms.laycanTo, '');
    assert.equal(draft.hires.length, 1);
    assert.equal(draft.hires[0].deliveryDate, '12-11-2026 08:00');
    assert.equal(draft.hires[0].dailyHire, '19000');
    assert.equal(isRetainedTcInRecap(saved), true);
    assert.equal(shouldIncludeTcInInPayload(saved), true);
  });

  it('keeps authentic legacy slave rows and does not blank Hire from parent', () => {
    const legacy = {
      recapSource: TC_IN_RECAP_SOURCE.LEGACY,
      hires: [{
        deliveryDate: '15-11-2026 00:00',
        redeliveryDate: '25-11-2026 00:00',
        voyageDays: '10',
        dailyHire: '18000',
        nettHireage: '180000',
        randomId: 'slave-1',
      }],
      deliveryBunkers: [],
      redeliveryBunkers: [],
      offHires: [],
    };
    assert.equal(isRetainedTcInRecap(legacy), true);
    assert.equal(shouldIncludeTcInInPayload(legacy), true);
    const draft = buildTcInRecapDraft(TWO_LEG_PARENT, legacy);
    assert.equal(draft.hires.length, 1);
    assert.equal(draft.hires[0].deliveryDate, '15-11-2026 00:00');
    assert.equal(draft.hires[0].dailyHire, '18000');
    assert.equal(draft.hires[0].randomId, 'slave-1');
  });

  it('keeps linked period contract rows via provenance', () => {
    const period = {
      recapSource: TC_IN_RECAP_SOURCE.PERIOD,
      hires: [{
        deliveryDate: '01-12-2026 00:00',
        redeliveryDate: '31-12-2026 00:00',
        voyageDays: '30',
        dailyHire: '20000',
      }],
    };
    assert.equal(resolveLoadedTcInRecapSource(period), TC_IN_RECAP_SOURCE.PERIOD);
    const draft = buildTcInRecapDraft(TWO_LEG_PARENT, period);
    assert.equal(draft.hires[0].deliveryDate, '01-12-2026 00:00');
    assert.equal(draft.hires[0].dailyHire, '20000');
  });

  it('resolveLoadedTcInRecapSource maps untagged API snapshots and slaves', () => {
    assert.equal(
      resolveLoadedTcInRecapSource({ recapVersion: 1, hires: [] }),
      TC_IN_RECAP_SOURCE.SNAPSHOT,
    );
    assert.equal(
      resolveLoadedTcInRecapSource({ hires: [{ randomId: 'x' }] }),
      TC_IN_RECAP_SOURCE.LEGACY,
    );
  });

  it('treats untagged date/rate-only JSON as synthetic, not retained legacy', () => {
    const dateRateOnly = {
      hires: [{ deliveryDate: '10-11-2026', dailyHire: '21500', voyageDays: '10' }],
      ilohc: '50',
    };
    assert.equal(hasTcInRecapSignal(dateRateOnly), false);
    assert.equal(resolveLoadedTcInRecapSource(dateRateOnly), TC_IN_RECAP_SOURCE.SYNTHETIC);
    assert.equal(isRetainedTcInRecap(dateRateOnly), false);
    assert.equal(shouldIncludeTcInInPayload(dateRateOnly), false);
    assert.equal(hasSavedTcInRecap(dateRateOnly), false);
    // Live calc may still produce a non-zero figure from days×rate; save must gate on shouldInclude.
    assert.ok(Number(calcTcInFinalHireage(dateRateOnly).finalHireage) > 0);
  });

  it('bare legacy shell without signal is not retained and shows Add', () => {
    const bare = { recapSource: TC_IN_RECAP_SOURCE.LEGACY, hires: [] };
    assert.equal(isRetainedTcInRecap(bare), false);
    assert.equal(shouldIncludeTcInInPayload(bare), false);
    assert.equal(hasSavedTcInRecap(bare), false);
  });

  it('legacy shell with empty hires keeps parent trip legs and blank Hire', () => {
    const legacyShell = {
      recapSource: TC_IN_RECAP_SOURCE.LEGACY,
      hires: [],
      deliveryBunkers: [{ bunkerId: '1', qty: '10', price: '100' }],
    };
    assert.equal(isRetainedTcInRecap(legacyShell), true);
    assert.equal(hasSavedTcInRecap(legacyShell), true);
    const draft = buildTcInRecapDraft(TWO_LEG_PARENT, legacyShell);
    assert.equal(draft.hires.length, 2);
    assert.equal(draft.hires[0].deliveryDate, '10-11-2026 08:00');
    assert.equal(draft.hires[1].deliveryDate, '21-11-2026 00:00');
    assert.equal(draft.hires[0].dailyHire, '');
    assert.equal(draft.terms.laycanFrom, '01-11-2026 00:00');
    // Bunker-only retained data must survive even when hire rows are empty.
    assert.equal(draft.deliveryBunkers.length, 1);
    assert.equal(draft.deliveryBunkers[0].qty, '10');
    assert.equal(draft.deliveryBunkers[0].price, '100');
  });

  it('preserves off-hire-only legacy shells without requiring hire rows', () => {
    const offHireOnly = {
      recapSource: TC_IN_RECAP_SOURCE.LEGACY,
      hires: [],
      offHires: [{ from: '12-11-2026 00:00', to: '13-11-2026 00:00', amount: '500' }],
    };
    assert.equal(isRetainedTcInRecap(offHireOnly), true);
    const draft = buildTcInRecapDraft(TWO_LEG_PARENT, offHireOnly);
    assert.equal(draft.hires.length, 2);
    assert.equal(draft.hires[0].dailyHire, '');
    assert.equal(draft.offHires.length, 1);
    assert.equal(draft.offHires[0].from, '12-11-2026 00:00');
    assert.equal(draft.offHires[0].amount, '500');
  });

  it('period bunker-only shells keep bunkers when hire rows are empty', () => {
    const periodShell = {
      recapSource: TC_IN_RECAP_SOURCE.PERIOD,
      hires: [],
      redeliveryBunkers: [{ bunkerId: '2', qty: '5', price: '200', amount: '1000' }],
    };
    const draft = buildTcInRecapDraft(TWO_LEG_PARENT, periodShell);
    assert.equal(draft.hires.length, 2);
    assert.equal(draft.redeliveryBunkers[0].qty, '5');
    assert.equal(draft.redeliveryBunkers[0].amount, '1000');
  });
});

describe('resolveXRate pure multiplier', () => {
  it('keeps finite rates including explicit 0', () => {
    assert.equal(resolveXRate('1'), 1);
    assert.equal(resolveXRate('1.5'), 1.5);
    assert.equal(resolveXRate(0), 0);
    assert.equal(resolveXRate('0'), 0);
  });

  it('treats blank and non-numeric as 0', () => {
    assert.equal(resolveXRate(''), 0);
    assert.equal(resolveXRate('abc'), 0);
    assert.equal(resolveXRate(undefined), 0);
    assert.equal(resolveXRate(null), 0);
  });
});

describe('TC In X-RATE hire-currency multiplier', () => {
  const baseDraft = {
    periods: [{
      ...EMPTY_TC_IN_PERIOD,
      terms: normalizeTcInTerms({
        exchangeRate: '1',
        ballastBonus: '1000',
        cveMonth: '500',
        ilohcUsd: '250',
      }),
      // Legs carry the terms, as patchTerms / buildTcInRecapDraft leave them.
      hires: applyTcInTermsToHires(
        [{ voyageDays: '10', dailyHire: '10000' }],
        { ballastBonus: '1000', cveMonth: '500' },
        { onlyPresent: true },
      ),
      // Owner's-account bunker (ChkOFFHireCal ticked) reduces hire; unticked rows do not.
      offHires: [{ days: '2', hireRate: '10000', bunkers: [{ qty: '1', price: '100', onOwner: true }] }],
    }],
    preTc: { expenses: [{ amount: '50' }] },
    expenses: [{ amount: '75', addToTotal: true }],
  };

  it('defaults (rate 1) leave hire payable unchanged', () => {
    const gross = calcTcInGrossHireExpense(baseDraft);
    // PHP updatetcestimatecal.php: CVE = (month * 12 / 365) * voyage days, not the raw month.
    const cve = ((500 * 12) / 365) * 10;
    assert.equal(gross.totalHirePayable, (100000 + 1000 + cve + 250).toFixed(2));
    assert.equal(gross.tripHireAmt, '100000.00');
    // off-hire hire 20000 + owner's-account bunker 100
    assert.equal(gross.lessOffHire, '20100.00');
    assert.equal(gross.preTcTotal, '50.00');
    assert.equal(gross.tcExpensesTotal, '75.00');
  });

  it('prorates CVE/Month across voyage days instead of charging the flat month', () => {
    const gross = calcTcInGrossHireExpense({
      periods: [{
        ...EMPTY_TC_IN_PERIOD,
        terms: normalizeTcInTerms({ cveMonth: '3000', exchangeRate: '1' }),
        hires: [{ voyageDays: '22', dailyHire: '10000', cveMonth: '3000' }],
        offHires: [],
      }],
    });
    const cve = ((3000 * 12) / 365) * 22;
    assert.equal(gross.totalHirePayable, (220000 + cve).toFixed(2));
    assert.notEqual(gross.totalHirePayable, '223000.00');
  });

  it('multiplies hire-currency USD fields by 1.5 and leaves bunkers/pre-tc/expenses', () => {
    const draft = {
      ...baseDraft,
      periods: [{
        ...baseDraft.periods[0],
        terms: normalizeTcInTerms({
          ...baseDraft.periods[0].terms,
          exchangeRate: '1.5',
        }),
      }],
    };
    const gross = calcTcInGrossHireExpense(draft);
    // The leg CVE amount is rounded to cents (txtTCHireargeCVEAMT) before X-RATE applies.
    const cve = Number((((500 * 12) / 365) * 10).toFixed(2)) * 1.5;
    const payable = 150000 + 1500 + cve + 375;
    assert.equal(gross.totalHirePayable, payable.toFixed(2));
    assert.equal(gross.tripHireAmt, '150000.00');
    // off-hire hire 20000*1.5 + bunker 100
    assert.equal(gross.lessOffHire, '30100.00');
    assert.equal(gross.preTcTotal, '50.00');
    assert.equal(gross.tcExpensesTotal, '75.00');
    assert.equal(gross.netHireExpense, (payable - 30100).toFixed(2));
  });

  it('zeros hire-currency USD fields when exchange rate is 0', () => {
    const draft = {
      ...baseDraft,
      periods: [{
        ...baseDraft.periods[0],
        terms: normalizeTcInTerms({
          ...baseDraft.periods[0].terms,
          exchangeRate: '0',
        }),
      }],
    };
    const gross = calcTcInGrossHireExpense(draft);
    assert.equal(gross.totalHirePayable, '0.00');
    assert.equal(gross.tripHireAmt, '0.00');
    // only bunker remains in less off-hire
    assert.equal(gross.lessOffHire, '100.00');
    assert.equal(gross.netHireExpense, '-100.00');
    assert.equal(gross.netHirePerDay, (-100 / 8).toFixed(2));
    assert.equal(gross.preTcTotal, '50.00');
    assert.equal(gross.grossHireExpense, (-100 + 50 + 75).toFixed(2));
  });

  it('scales Final TC In Hireage hire-currency legs by period exchange rate', () => {
    const tcIn = {
      terms: normalizeTcInTerms({ exchangeRate: '2' }),
      hires: [{ voyageDays: '10', dailyHire: '10000' }],
      offHires: [{ days: '1', hireRate: '10000' }],
      deliveryBunkers: [{ qty: '2', price: '50' }],
      redeliveryBunkers: [],
      ilohc: '100',
      awrpCost: '25',
    };
    const atOne = calcTcInFinalHireage({ ...tcIn, terms: normalizeTcInTerms({ exchangeRate: '1' }) });
    // nett hireage 100000 - off 10000 + ilohc 100 + del bunkers 100 + awrp 25
    assert.equal(atOne.finalHireage, '90225.00');

    const atTwo = calcTcInFinalHireage(tcIn);
    // hire currency (100000 - 10000 + 100) * 2 + bunkers 100 + awrp 25
    assert.equal(atTwo.finalHireage, '180325.00');

    const atZero = calcTcInFinalHireage({
      ...tcIn,
      terms: normalizeTcInTerms({ exchangeRate: '0' }),
    });
    // hire currency * 0 + bunkers 100 + awrp 25
    assert.equal(atZero.finalHireage, '125.00');
  });
});

describe('resolveNetHireInExpenseForContract (outer Expenses surface)', () => {
  const retainedTcIn = {
    recapSource: TC_IN_RECAP_SOURCE.SNAPSHOT,
    periods: [{
      terms: normalizeTcInTerms({ exchangeRate: '1' }),
      hires: [{ voyageDays: '22', dailyHire: '10000', hireage: '220000' }],
      offHires: [],
    }],
    hires: [{ voyageDays: '22', dailyHire: '10000', hireage: '220000' }],
    offHires: [],
  };

  it('hides the row for TC out', () => {
    assert.equal(resolveNetHireInExpenseForContract('tcout', retainedTcIn), null);
  });

  it('matches popup Net Hire Expense for TC in/TC out', () => {
    const expected = calcTcInGrossHireExpense(retainedTcIn).netHireExpense;
    assert.equal(resolveNetHireInExpenseForContract('tcinout', retainedTcIn), expected);
    assert.equal(expected, '220000.00');
  });

  it('shows 0.00 for TC in/TC out when TC In recap is not retained', () => {
    assert.equal(
      resolveNetHireInExpenseForContract('tcinout', { recapSource: TC_IN_RECAP_SOURCE.SYNTHETIC }),
      '0.00',
    );
  });
});

describe('syncRedeliveryFromDelivery', () => {
  it('keeps the redelivery price and date when delivery quantity changes', () => {
    const next = syncRedeliveryFromDelivery(
      [{ bunkerId: '1', qty: '12', price: '500', gradeName: 'VLSFO' }],
      [{ bunkerId: '1', qty: '10', price: '400', bunkerDate: '30-11-2026', gradeName: 'VLSFO' }],
      '01-12-2026',
    );
    assert.equal(next[0].price, '400');
    assert.equal(next[0].qty, '12');
    assert.equal(next[0].amount, '4800.00');
    assert.equal(next[0].bunkerDate, '30-11-2026');
  });

  it('keeps an explicit zero price and does not reuse a price after the grade changes', () => {
    const next = syncRedeliveryFromDelivery(
      [
        { bunkerId: '2', qty: '5', price: '300', gradeName: 'LSMGO' },
        { bunkerId: '1', qty: '4', price: '500', gradeName: 'VLSFO' },
      ],
      [{ bunkerId: '1', qty: '1', price: '0', gradeName: 'VLSFO' }],
      '',
    );
    assert.equal(next[0].price, '300');
    assert.equal(next[0].amount, '1500.00');
    assert.equal(next[1].price, '0');
    assert.equal(next[1].qty, '4');
    assert.equal(next[1].amount, '0.00');
  });

  it('seeds a blank redelivery from the delivery price', () => {
    const next = syncRedeliveryFromDelivery(
      [{ bunkerId: '1', qty: '10', price: '500' }],
      [],
      '30-11-2026',
    );
    assert.equal(next[0].price, '500');
    assert.equal(next[0].amount, '5000.00');
    assert.equal(next[0].bunkerDate, '30-11-2026');
  });
});

describe('Legacy rounding, TC In', () => {
  it('sums 2-decimal bunker boxes and matches the Legacy Final Hire-age to the cent', () => {
    const final = calcTcInFinalHireage({
      terms: { exchangeRate: '1' },
      hires: [{ deliveryDate: '03-12-2026 05:13', redeliveryDate: '29-12-2026 17:47', dailyHire: '11111.11', ballastBonus: '1000.25', addCommPct: '2.5', brokerCommPct: '1.25', cveMonth: '1500.5' }],
      deliveryBunkers: [{ qty: '415.176', price: '975.005' }],
      redeliveryBunkers: [{ qty: '389.413', price: '632.123' }],
      offHires: [{ from: '12-12-2026 01:01', to: '13-12-2026 13:13', hireRate: '11111.11', bunkers: [{ qty: '7.777', price: '599.99', onOwner: true }] }],
      offHireCveMonth: '1500.5',
      ilohc: '3000',
    });
    // Legacy Ops TC worksheet, same inputs.
    assert.equal(final.bunkerDifferential, '158641.77');
    assert.equal(final.offHireCveAmt, '74.49');
    assert.equal(final.lessOffHire, '21499.83');
    assert.equal(final.finalHireage, '426080.88');
  });
});

describe('dated trip days', () => {
  it('prices the leg on days rounded to 5 decimals and a 2-decimal hireage, like Legacy', () => {
    // updatetcestimatecal.php: getTimeDiff → 26.70347; hireage_amt = (6500 × 26.70347).toFixed(2).
    const row = resolveHireRow({
      deliveryDate: '04-12-2026 07:07',
      redeliveryDate: '31-12-2026 00:00',
      dailyHire: '6500',
      addCommPct: '3.75',
      brokerCommPct: '1.25',
    });
    assert.equal(row.voyageDays, '26.7035');
    assert.equal(row.hireage, '173572.55');
    assert.equal(row.addCommAmt, '6508.97');
    assert.equal(row.brokerCommAmt, '2169.66');
    assert.equal(row.nettHireage, '164893.92');
  });

  it('uses the date span for hire and the sidebar when a different day count is stored', () => {
    const row = resolveHireRow({
      deliveryDate: '01-11-2026 00:00',
      redeliveryDate: '23-11-2026 00:00',
      voyageDays: '25',
      dailyHire: '10000',
    }, { keepDays: true });
    assert.equal(row.voyageDays, '22');
    assert.equal(row.hireage, '220000.00');

    const gross = calcTcInGrossHireExpense({
      periods: [{
        ...EMPTY_TC_IN_PERIOD,
        hires: [{
          deliveryDate: '01-11-2026 00:00',
          redeliveryDate: '23-11-2026 00:00',
          voyageDays: '25',
          dailyHire: '10000',
        }],
        offHires: [],
      }],
    });
    assert.equal(gross.tripDays, '22');
    assert.equal(gross.tripHireAmt, '220000.00');
  });

  it('keeps a manual day count when the trip has no date pair', () => {
    const row = resolveHireRow({ voyageDays: '25', dailyHire: '10000' }, { keepDays: true });
    assert.equal(row.voyageDays, '25');
    assert.equal(row.hireage, '250000.00');
  });
});

// Legacy getFinalCalculation TC In block (updatetcestimatecal.php:1852-1910).
describe('TC In Less Off Hire (Legacy getFinalCalculation)', () => {
  it('F-11: off-hire CVE uses typed days of every row, dated or not', () => {
    // OffhireDays = Σ txtTCOffHireDays_ = 3 → 1500 × 12 / 365 × 3 = 147.95
    const typedOnly = calcTcInFinalHireage({
      hires: [],
      offHires: [{ days: '3', hireRate: '' }],
      offHireCveMonth: '1500',
    });
    assert.equal(typedOnly.offHireCveAmt, '147.95');
    assert.equal(typedOnly.lessOffHire, '147.95');

    // Dated row (2 days) + typed row (1 day) → 3 days; hire 2×100 + 1×100.
    const mixed = calcTcInFinalHireage({
      hires: [],
      offHires: [
        { from: '01-11-2026 00:00', to: '03-11-2026 00:00', hireRate: '100' },
        { days: '1', hireRate: '100' },
      ],
      offHireCveMonth: '1500',
    });
    assert.equal(mixed.offHireCveAmt, '147.95');
    assert.equal(mixed.lessOffHire, '447.95');
  });

  it('A2-6: only owner-flagged bunkers count, and rows beat a stored total', () => {
    const tcIn = {
      hires: [],
      offHires: [{
        days: '1',
        hireRate: '0',
        bunkers: [{ qty: '10', price: '500' }, { qty: '2', price: '100', onOwner: true }],
      }],
      bunkerOnOwner: '9999',
    };
    const final = calcTcInFinalHireage(tcIn);
    assert.equal(final.bunkerOnOwner, '200.00');
    assert.equal(final.lessOffHire, '200.00');
    // A2-1 popup uses the same rule.
    assert.equal(calcTcInGrossHireExpense(tcIn).lessOffHire, '200.00');

    const unflagged = calcTcInFinalHireage({
      hires: [],
      offHires: [{ days: '1', hireRate: '0', bunkers: [{ qty: '10', price: '500' }] }],
    });
    assert.equal(unflagged.bunkerOnOwner, '');
    assert.equal(unflagged.lessOffHire, '0.00');
  });

  it('A2-6: stored Bunker on Owner is used only when no bunker rows are loaded', () => {
    const final = calcTcInFinalHireage({
      hires: [],
      offHires: [{ days: '1', hireRate: '0' }],
      bunkerOnOwner: '750',
    });
    assert.equal(final.bunkerOnOwner, '750');
    assert.equal(final.lessOffHire, '750.00');
  });

  it('A2-1: popup Less Off-Hire includes the off-hire CVE like Final TC In Hireage', () => {
    const tcIn = { hires: [], offHires: [{ days: '3', hireRate: '100' }], offHireCveMonth: '1500' };
    assert.equal(calcTcInGrossHireExpense(tcIn).lessOffHire, calcTcInFinalHireage(tcIn).lessOffHire);
    assert.equal(calcTcInGrossHireExpense(tcIn).lessOffHire, '447.95');
  });
});

describe('TC-03 TC In bunker differential', () => {
  const tcIn = {
    recapVersion: 1,
    hires: [{ deliveryDate: '08-11-2026 00:00', redeliveryDate: '30-11-2026 00:00', dailyHire: '10000' }],
    deliveryBunkers: [{ bunkerId: '1', qty: '12', price: '500' }],
    redeliveryBunkers: [{ bunkerId: '1', qty: '12', price: '400' }],
  };

  it('reaches dialog Net Hire Expense, the parent reference row and Final TC In Hireage', () => {
    // txtFinalHireargeAmt: 220,000 + ΣDel 6,000 − ΣReDel 4,800 = 221,200
    const gross = calcTcInGrossHireExpense(tcIn);
    assert.equal(gross.bunkerDifferential, '1200.00');
    assert.equal(gross.netHireExpense, '221200.00');
    assert.equal(resolveNetHireInExpenseForContract('tcinout', tcIn), '221200.00');
    assert.equal(calcTcInFinalHireage(tcIn).finalHireage, '221200.00');
  });
});

describe('TC-05 dialog CVE/Month feeds per-leg CVE', () => {
  const leg = { deliveryDate: '08-11-2026 00:00', redeliveryDate: '30-11-2026 00:00', dailyHire: '10000' };

  it('recomputes each leg CVE amount (3000 × 12 / 365 × 22 = 2169.86)', () => {
    const [row] = applyTcInCveMonthToHires([{ ...leg, voyageDays: '22', cveMonth: '0' }], '3000');
    assert.equal(row.cveMonth, '3000');
    assert.equal(row.cveAmt, '2169.86');
    assert.equal(row.voyageDays, '22');
  });

  it('a terms edit reaches Final TC In Hireage (patchTerms path)', () => {
    const prev = syncPeriodOneToLegacy({
      recapVersion: 1,
      periods: [{ terms: { cveMonth: '0' }, hires: [{ ...leg, cveMonth: '0' }] }],
    });
    const p0 = {
      ...prev.periods[0],
      terms: normalizeTcInTerms({ ...prev.periods[0].terms, cveMonth: '3000' }),
    };
    p0.hires = applyTcInCveMonthToHires(p0.hires, '3000');
    const next = syncPeriodOneToLegacy({ ...prev, terms: p0.terms, periods: [p0] });
    assert.equal(calcTcInFinalHireage(next).finalHireage, '222169.86');
  });
});

describe('TC-01 Trip Schedule keeps d-m-Y H:i', () => {
  it('adds 00:00 to a bare date and keeps explicit times and empty sentinels', () => {
    assert.equal(withMidnightTime('08-11-2026'), '08-11-2026 00:00');
    assert.equal(withMidnightTime('08-11-2026 09:05'), '08-11-2026 09:05');
    assert.equal(withMidnightTime(''), '');
    assert.equal(withMidnightTime('01-01-1970'), '');
    assert.equal(withMidnightTime('01-01-1970 08:00'), '');
  });

  it('copies master-only dates into the TC In recap with 00:00, keeping a master time', () => {
    const fresh = buildTcInRecapDraft({ delDate: '08-11-2026', reDelDate: '30-11-2026' }, null);
    assert.equal(fresh.hires[0].deliveryDate, '08-11-2026 00:00');
    assert.equal(fresh.hires[0].redeliveryDate, '30-11-2026 00:00');
    assert.equal(fresh.hires[0].voyageDays, '22');

    const timed = buildTcInRecapDraft({
      delDate: '08-11-2026', delDateTime: '08-11-2026 09:05', reDelDate: '30-11-2026',
    }, null);
    assert.equal(timed.hires[0].deliveryDate, '08-11-2026 09:05');
  });

  it('shows 00:00 on a retained date-only draft when reopened', () => {
    const reopened = buildTcInRecapDraft({}, {
      recapVersion: 1,
      periods: [{
        terms: {},
        hires: [{ deliveryDate: '08-11-2026', redeliveryDate: '30-11-2026 09:05', dailyHire: '10000' }],
      }],
    });
    assert.equal(reopened.periods[0].hires[0].deliveryDate, '08-11-2026 00:00');
    assert.equal(reopened.periods[0].hires[0].redeliveryDate, '30-11-2026 09:05');
  });
});

describe('F-3 TC calc save payload keeps hire-currency inputs', () => {
  it('does not replace ballast bonus / ILOHC inputs with X-RATE-converted totals', () => {
    const inputs = { exchangeRate: '1.1', ballastBonus: '1000', ilohcAmt: '250', cveMonth: '0' };
    const totals = calcTcTotals(inputs);
    assert.equal(totals.ballastBonus, '1100.00');
    assert.equal(totals.ilohcAmt, '275.00');
    const calc = mergeTcCalcForSave(inputs, totals);
    assert.equal(calc.ballastBonus, '1000');
    assert.equal(calc.ilohcAmt, '250');
    assert.equal(calc.nettHireInvoice, totals.nettHireInvoice);
  });
});

// Legacy hand-entry case run on Bainbridge Ops worksheet (updatecost_sheet_tc.php, FUGA):
// Final Hire-age 573,936.88. TC Terms reach every leg; popup and parent show one figure.
describe('TC In TC Terms reach the legs and one Final Hire-age (Legacy parity)', () => {
  const detail = {
    hirePeriods: [{ delDate: '01-11-2026 12:00', reDelDate: '01-12-2026 12:00', days: '30' }],
    addComm: '3.75',
    brokerComm: '1.25',
    cveMonth: '1200',
    ballastBonus: '5000',
    ilohcUsd: '4000',
  };

  function legacyCase() {
    const draft = buildTcInRecapDraft(detail, null);
    const p0 = draft.periods[0];
    const hires = p0.hires.map((row) => resolveHireRow({ ...row, dailyHire: '20000' }));
    const offHires = [{
      from: '10-11-2026 00:00',
      to: '11-11-2026 12:00',
      hireRate: '20000',
      bunkers: [{ qty: '10', price: '600', onOwner: true }],
    }];
    return syncPeriodOneToLegacy({
      ...draft,
      periods: [{ ...p0, hires, offHires }],
      deliveryBunkers: [{ qty: '500', price: '600' }],
      redeliveryBunkers: [{ qty: '450', price: '600' }],
      offHireCveMonth: '1200',
    });
  }

  it('seeds AD Comm, Brokerage, CVE and Ballast from TC Terms onto the leg', () => {
    const [leg] = legacyCase().hires;
    assert.equal(leg.addCommPct, '3.75');
    assert.equal(leg.brokerCommPct, '1.25');
    assert.equal(leg.cveMonth, '1200');
    assert.equal(leg.ballastBonus, '5000');
    assert.equal(leg.grossHireage, '605000.00');
    assert.equal(leg.addCommAmt, '22687.50'); // on gross
    assert.equal(leg.brokerCommAmt, '7500.00'); // on hireage
    assert.equal(leg.nettHireage, '574812.50');
    assert.equal(leg.cveAmt, '1183.56');
  });

  it('matches Legacy Final Hire-age, and the popup Net Hire Expense equals it', () => {
    const tcIn = legacyCase();
    const final = calcTcInFinalHireage(tcIn);
    assert.equal(final.offHireCveAmt, '59.18');
    assert.equal(final.lessOffHire, '36059.18');
    assert.equal(final.finalHireage, '573936.88');
    const gross = calcTcInGrossHireExpense(tcIn);
    assert.equal(gross.netHireExpense, '573936.88');
    assert.equal(gross.totalHirePayable, '579996.06');
    assert.equal(gross.bunkerDifferential, '30000.00');
    assert.equal(gross.lessOffHire, '36059.18');
    assert.equal(resolveNetHireInExpenseForContract('tcinout', { ...tcIn, recapSource: TC_IN_RECAP_SOURCE.SNAPSHOT }), '573936.88');
  });

  it('a single term edit moves every leg and Final Hire-age by the Legacy amount', () => {
    const tcIn = legacyCase();
    const base = Number(calcTcInFinalHireage(tcIn).finalHireage);
    const edit = (key, value) => {
      const p0 = tcIn.periods[0];
      const terms = normalizeTcInTerms({ ...p0.terms, [key]: value });
      const hires = applyTcInTermsToHires(p0.hires, { [key]: value }, { onlyPresent: true });
      const next = syncPeriodOneToLegacy({ ...tcIn, periods: [{ ...p0, terms, hires }] });
      return Number(calcTcInFinalHireage(next).finalHireage) - base;
    };
    // Ballast 5000 → 0: loses 5000 less AD Comm 3.75% = 4812.50.
    assert.equal(edit('ballastBonus', '').toFixed(2), '-4812.50');
    // AD Comm 3.75 → 5: 1.25% more of gross 605000.
    assert.equal(edit('addComm', '5').toFixed(2), '-7562.50');
    // Brokerage 1.25 → 0: brokerage was 1.25% of hireage 600000.
    assert.equal(edit('brokerComm', '').toFixed(2), '7500.00');
    // CVE 1200 → 0: 1200 × 12 / 365 × 30.
    assert.equal(edit('cveMonth', '').toFixed(2), '-1183.56');
  });

  it('a second leg inherits the rates but not the ballast lump sum', () => {
    const hires = applyTcInTermsToHires(
      [{ voyageDays: '10', dailyHire: '1000' }, { voyageDays: '10', dailyHire: '1000' }],
      { ballastBonus: '5000', addComm: '2', brokerComm: '1', cveMonth: '300' },
    );
    assert.equal(hires[0].ballastBonus, '5000');
    assert.equal(hires[1].ballastBonus, '');
    assert.equal(hires[1].addCommPct, '2');
    assert.equal(hires[1].brokerCommPct, '1');
    assert.equal(hires[1].cveMonth, '300');
  });
});

// Legacy reference: the Ops TC worksheet with the extension legs entered as Legacy legs 3-4 (per-leg terms) and its
// off-hire as TC off-hire row 2: Final Hireage 642059.43, TC Less Off Hire 25068.27, Off-Hire CVE 111.98.
describe('TC In Add Period (Extension)', () => {
  const terms1 = { exchangeRate: '1', ballastBonus: '1000.25', addComm: '2.5', brokerComm: '1.25', cveMonth: '1500.5', ilohcUsd: '3000' };
  const legs1 = applyTcInTermsToHires([
    { deliveryDate: '03-12-2026 05:13', redeliveryDate: '15-12-2026 11:11', dailyHire: '11111.11' },
    { deliveryDate: '15-12-2026 11:11', redeliveryDate: '29-12-2026 23:59', dailyHire: '10987.65' },
  ], terms1);
  const offs1 = [{ reason: 'tc in off', from: '12-12-2026 01:01', to: '13-12-2026 13:13', hireRate: '11111.11' }];
  const tcIn = {
    terms: terms1,
    hires: legs1,
    offHires: offs1,
    ilohc: '3000',
    offHireCveMonth: '1500.5',
    deliveryBunkers: [{ qty: '415.176', price: '975.005' }],
    redeliveryBunkers: [{ qty: '389.413', price: '632.123' }],
    periods: [
      { terms: terms1, hires: legs1, offHires: offs1 },
      {
        terms: { exchangeRate: '1', ballastBonus: '', addComm: '2.5', brokerComm: '1.25', cveMonth: '1500.5', ilohcUsd: '' },
        hires: [
          { deliveryDate: '29-12-2026 23:59', redeliveryDate: '10-01-2027 00:00', dailyHire: '10500' },
          { deliveryDate: '10-01-2027 00:00', redeliveryDate: '20-01-2027 06:30', dailyHire: '10750.25' },
        ],
        offHires: [{ reason: 'ext tc in off', from: '12-01-2027 01:01', to: '12-01-2027 19:19', hireRate: '10750.25' }],
      },
    ],
  };

  it('prices extension legs with their own terms, as Legacy legs, on the page and on the server', () => {
    const final = calcTcInFinalHireage(tcIn);
    assert.equal(final.finalHireage, '642059.43');
    assert.equal(final.lessOffHire, '25068.27');
    assert.equal(final.offHireCveAmt, '111.98');
    const resolved = withResolvedTcInExtensions(tcIn);
    assert.equal(resolved.periods[1].hires[0].nettHireage, '111175.73');
    assert.equal(computeTcInFinalHireage(resolved).finalHireage, '642059.43');
  });

  it('adds extension days and hire to the popup Expenses panel', () => {
    const gross = calcTcInGrossHireExpense(tcIn);
    assert.equal(gross.netHireExpense, '642059.43');
    assert.equal(gross.netTcDays, '45.7826');
  });
});

describe('TC In Off-Hire CVE days', () => {
  it('sums the 4-decimal Days boxes before rounding to 2 decimals, as Legacy does', () => {
    // 3 and 33 minutes: boxes 0.0021 + 0.0229 = 0.03 → 3,650 × 12 / 365 × 0.03 = 3.60 (5-decimal days give 0.02 → 2.40).
    const tcIn = {
      hires: [],
      offHireCveMonth: '3650',
      offHires: [
        { reason: 'a', from: '01-01-2026 10:00', to: '01-01-2026 10:03', hireRate: '0' },
        { reason: 'b', from: '02-01-2026 10:00', to: '02-01-2026 10:33', hireRate: '0' },
      ],
    };
    assert.equal(calcTcInFinalHireage(tcIn).offHireCveAmt, '3.60');
  });
});

describe('TC In extension owner bunkers', () => {
  it('counts Period 2 owner bunkers once, also after Apply stores the recap scalar', () => {
    const tcIn = {
      hires: [{ deliveryDate: '', redeliveryDate: '', voyageDays: '1', dailyHire: '1000' }],
      offHires: [],
      periods: [
        { terms: { exchangeRate: '1' }, hires: [], offHires: [] },
        { terms: { exchangeRate: '1' }, hires: [], offHires: [{ reason: 'x', days: '0', hireRate: '0',
          bunkers: [{ bunkerId: '1', qty: '10', price: '10', onOwner: true }] }] },
      ],
    };
    const first = calcTcInFinalHireage(tcIn);
    assert.equal(first.finalHireage, '900.00');
    assert.equal(first.bunkerOnOwner, '100.00');
    const applied = { ...tcIn, bunkerOnOwner: first.periodOneBunkerOnOwner };
    assert.equal(calcTcInFinalHireage(applied).finalHireage, '900.00');
    assert.equal(calcTcInFinalHireage({ ...applied, periods: [applied.periods[0]] }).finalHireage, '1000.00');
  });
});
