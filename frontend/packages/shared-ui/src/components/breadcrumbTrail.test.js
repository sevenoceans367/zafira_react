import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBreadcrumbTrail } from './breadcrumbTrail.js';

const labels = (trail) => trail.map((crumb) => crumb.label);
const HOME = { label: 'Home', href: '/' };
const SOC = { label: 'SOC', href: '/internal-user/vc' };
const SPOT_OPS = { label: 'Spot Ops', href: '/internal-user/vc/ops/in-ops-glance' };

test('drops the leaf when it is also listed as a crumb', () => {
  const trail = buildBreadcrumbTrail([HOME, SOC, SPOT_OPS, { label: 'Spot Ops' }], 'Spot Ops');
  assert.deepEqual(labels(trail), ['SOC', 'Spot Ops']);
  assert.equal(trail.at(-1).current, true);
});

test('drops a hub listed twice and the repeated leaf', () => {
  const trail = buildBreadcrumbTrail(
    [HOME, SOC, SPOT_OPS, { ...SPOT_OPS }, { label: 'Documents' }],
    'Documents',
  );
  assert.deepEqual(labels(trail), ['SOC', 'Spot Ops', 'Documents']);
  assert.equal(trail[1].href, SPOT_OPS.href);
});

test('keeps a distinct leaf after parents', () => {
  const trail = buildBreadcrumbTrail([HOME, SOC, SPOT_OPS], 'Worksheet T001');
  assert.deepEqual(labels(trail), ['SOC', 'Spot Ops', 'Worksheet T001']);
});

test('a later duplicate lends its link to an unlinked crumb', () => {
  const trail = buildBreadcrumbTrail([{ label: 'SOC' }, SOC], 'Reports');
  assert.deepEqual(labels(trail), ['SOC', 'Reports']);
  assert.equal(trail[0].href, SOC.href);
});

test('handles missing input', () => {
  assert.deepEqual(buildBreadcrumbTrail(undefined, undefined), []);
  assert.deepEqual(labels(buildBreadcrumbTrail(null, 'Home')), ['Home']);
});
