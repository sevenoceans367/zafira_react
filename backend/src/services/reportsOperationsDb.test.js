import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  bunkerLine,
  dailyPositionArrivedEtc,
  dailyPositionEta,
  dailyPositionStage,
} from './reportsOperationsDb.js';

const checklist = (entries) => (name) => entries[name] ?? '';

describe('reportsOperationsDb daily position stages (options.php getDailyPositionReport)', () => {
  it('puts a port with an ETA notice and no arrival under "towards"', () => {
    const value = checklist({ 'ETA 10 DAYS': '15-09-2026 10:00' });
    assert.equal(dailyPositionStage(value, false), true);
    assert.equal(dailyPositionStage(value, true), false);
  });

  it('puts an arrived, not sailed port under "at"', () => {
    const value = checklist({ 'ETA 1 DAY': '15-09-2026 10:00', 'ACTUAL ARRIVAL': '16-09-2026 14:00' });
    assert.equal(dailyPositionStage(value, false), false);
    assert.equal(dailyPositionStage(value, true), true);
  });

  it('drops a sailed port and a port with no checklist dates', () => {
    const sailed = checklist({ 'ACTUAL ARRIVAL': '16-09-2026 14:00', 'VESSEL SAILED': '18-09-2026 09:00' });
    assert.equal(dailyPositionStage(sailed, true), false);
    assert.equal(dailyPositionStage(checklist({}), false), false);
  });
});

describe('reportsOperationsDb daily position dates', () => {
  it('shows the latest ETA 7/5/3/2/1 day notice as d M Y H:i', () => {
    const value = checklist({ 'ETA 7 DAYS': '19-09-2026 08:00', 'ETA 3 DAYS': '21-09-2026 06:00' });
    assert.equal(dailyPositionEta(value), '21 Sep 2026 06:00');
  });

  it('leaves ETA blank when only the 30-10 day notices are set', () => {
    assert.equal(dailyPositionEta(checklist({ 'ETA 30 DAYS': '01-09-2026 08:00' })), '');
  });

  it('shows arrival / ETC as d-M-Y H:i and keeps free text arrivals', () => {
    assert.equal(
      dailyPositionArrivedEtc(checklist({ 'ACTUAL ARRIVAL': '16-09-2026 14:00', 'ETC/D': '19-09-2026 18:30' })),
      '16-Sep-2026 14:00/19-Sep-2026 18:30',
    );
    assert.equal(dailyPositionArrivedEtc(checklist({ 'ACTUAL ARRIVAL': '16-09-2026 14:00' })), '16-Sep-2026 14:00');
    assert.equal(dailyPositionArrivedEtc(checklist({ 'ACTUAL ARRIVAL': 'ARRVD' })), 'ARRVD');
  });
});

describe('reportsOperationsDb bunker consumption lines (options.php getBunkerConsumptionReport)', () => {
  it('formats grade, quantity and USD value', () => {
    assert.equal(bunkerLine('VLSFO', '120.500', '64000.00'), 'VLSFO - MT 120.500, USD 64000.00');
  });
});
