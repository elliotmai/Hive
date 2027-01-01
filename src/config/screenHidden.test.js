import test from 'node:test';
import assert from 'node:assert/strict';
import { appIds, appIdsFor } from './catalog.js';

test('a household screen leaves out Journal, Side Quest and Finances', () => {
  const on = appIdsFor(true);
  for (const id of ['journal', 'sidequest', 'finances']) {
    assert.ok(appIds.includes(id), `${id} is still in Hive`);
    assert.ok(!on.includes(id), `${id} is not on a screen`);
  }
  assert.ok(on.includes('wander') && on.includes('alcohol'));
});
test('a person on their own phone sees every app', () => assert.equal(appIdsFor(false), appIds));
