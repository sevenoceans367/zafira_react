import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Prod (MySQL 8) rejects COALESCE(latin1 column, utf8mb4 CASE) with "Illegal mix of collations";
// local MariaDB 10.1 allows it, so only this check catches a regression before deploy.
const files = ['estimatedRatioDb', 'pcctfDb', 'rateNetTonDb', 'scntDb', 'sdrRateDb', 'vesselTypeDb'];

test('masters Business Type fallback converts the latin1 column before COALESCE', () => {
  for (const f of files) {
    const src = readFileSync(new URL(`./${f}.js`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /COALESCE\(bt\.NAME,/, `${f}.js: wrap bt.NAME in CONVERT(... USING utf8mb4)`);
    assert.match(src, /COALESCE\(CONVERT\(bt\.NAME USING utf8mb4\), CASE/, `${f}.js`);
  }
});
