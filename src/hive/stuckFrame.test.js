import test from 'node:test';
import assert from 'node:assert/strict';
import { STUCK_AFTER_MS, isStuck } from './stuckFrame.js';

const base = { talks: true, visible: true, heard: false, openedAt: 0, now: STUCK_AFTER_MS };

test('silence past the limit is stuck', () => assert.equal(isStuck(base), true));
test('a slow load is not stuck before the limit', () => assert.equal(isStuck({ ...base, now: STUCK_AFTER_MS - 1 }), false));
test('an app that answered is never stuck, however slow', () => assert.equal(isStuck({ ...base, heard: true, now: 10 * STUCK_AFTER_MS }), false));
test('apps that do not talk to Hive, and hidden ones, are left alone', () => {
  assert.equal(isStuck({ ...base, talks: false }), false);
  assert.equal(isStuck({ ...base, visible: false }), false);
});
