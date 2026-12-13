import { test } from 'node:test';
import assert from 'node:assert/strict';
import { removalSummary } from './actions/kitchen.mjs';

test('the removal card shows each change and skips lines that change nothing', () => {
  const t = removalSummary([
    { name: 'Squash', unit: 'pieces', action: 'reduce', before: 3, after: 1 },
    { name: 'Salt', unit: 'boxes', action: 'reduce', before: 1, after: 0, kept: true },
    { name: 'Celery', unit: '', action: 'delete', before: 2, after: 0 },
    { name: 'Milk', unit: 'gallons', action: 'none', before: 1, after: 1 },
  ], 'composted');
  assert.match(t, /^Take out of KitchenHub \(composted\):/);
  assert.match(t, /Squash: 3 pieces → 1 pieces/);
  assert.match(t, /Salt: 1 boxes → 0 boxes \(always have/);
  assert.match(t, /Celery: remove all 2/);
  assert.doesNotMatch(t, /Milk/);
});
