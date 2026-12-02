import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { otherExpenseTotalPaid, tripPeriodLabels } from './paymentGridTcDb.js';

describe('payment_grid_tc.php trip headers', () => {
  it('renders one Trip/Period header per slave8 row', () => {
    const labels = tripPeriodLabels(2, [
      { DEL_DATE: new Date(2026, 0, 1, 8, 0), RE_DEL_DATE: new Date(2026, 1, 1, 12, 30) },
      { DEL_DATE: new Date(2026, 1, 1, 12, 30), RE_DEL_DATE: new Date(2026, 2, 15, 0, 0) },
    ]);
    assert.deepEqual(labels, [
      'Trip/Period 2 (01-01-2026 08:00 To 01-02-2026 12:30)',
      'Trip/Period 2 (01-02-2026 12:30 To 15-03-2026 00:00)',
    ]);
  });

  it('renders no header for a trip without a period row', () => {
    assert.deepEqual(tripPeriodLabels(1, []), []);
  });
});

describe('payment_grid_tc.php Other Expense total paid', () => {
  it('prints 0 when nothing is paid (NULL + NULL)', () => {
    assert.equal(otherExpenseTotalPaid('', ''), '0');
  });

  it('adds payment advice and request payments', () => {
    assert.equal(otherExpenseTotalPaid('1500', '250.5'), '1750.5');
  });
});
