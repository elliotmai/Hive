import test from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG, GROUPS, appIds, appUrl, setMadeApps } from './catalog.js';
import { madeEntries } from './made.js';
import { defaultLayout, normalize, placedApps } from '../hive/layout.js';

const row = (o = {}) => ({ id: 'a1b2', name: 'Egg Count', about: 'Counts the eggs', url: 'https://egg-count.flyingdoublemranch.com', ...o });

test('an app made in Live Canvas becomes a catalog entry with a picture and a color', () => {
  const e = madeEntries([row()])['made:a1b2'];
  assert.equal(e.name, 'Egg Count');
  assert.equal(e.glyph, 'paw');
  assert.match(e.color, /^#[0-9a-f]{6}$/);
  assert.equal(e.blurb, 'Counts the eggs');
});

test('it never asks Hive for a pass or the sign-in', () => {
  const e = madeEntries([row({ session: true, hive: true })])['made:a1b2'];
  assert.equal(e.session, undefined);
  assert.equal(e.hive, undefined);
  assert.equal(e.made, true);
});

test('an address outside our own hosts is left out', () => {
  for (const url of ['http://egg.vercel.app', 'https://evil.com', 'https://a.vercel.app.evil.com', 'https://a.vercel.app/x', 'javascript:alert(1)', null]) {
    assert.deepEqual(madeEntries([row({ url })]), {}, String(url));
  }
  assert.deepEqual(madeEntries(null), {});
});

test('the catalog takes made apps in and lets them go', () => {
  const before = appIds.length;
  assert.equal(setMadeApps([row()]), true);
  assert.equal(setMadeApps([row()]), false); // the same list changes nothing
  assert.ok(appIds.includes('made:a1b2') && CATALOG['made:a1b2']);
  assert.deepEqual(GROUPS['Made here'], ['made:a1b2']);
  assert.equal(appUrl('made:a1b2'), 'https://egg-count.flyingdoublemranch.com/');
  assert.equal(setMadeApps([]), true);
  assert.equal(appIds.length, before);
  assert.deepEqual(GROUPS['Made here'], []);
});

test('a new one lands on the home screen, a removed one stays off, a missing one comes back', () => {
  const base = normalize(defaultLayout(), ['board'], []);
  const on = normalize(base, ['board', 'made:x'], []);
  assert.ok(placedApps(on).has('made:x'));
  // Removed on purpose, then the list is empty for a while, then it is back.
  const off = { ...on, grid: on.grid.filter((i) => i.key !== 'made:x') };
  const gone = normalize(normalize(off, ['board'], []), ['board', 'made:x'], []);
  assert.ok(!placedApps(gone).has('made:x'));
  // Still on the home screen when the list went missing: it goes back.
  const back = normalize(normalize(on, ['board'], []), ['board', 'made:x'], []);
  assert.ok(placedApps(back).has('made:x'));
});
