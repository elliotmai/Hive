import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CATALOG } from './catalog.js';
import { TRACKED, PERSONAL_APPS, nativeOfScreen, coverage } from './tracking.js';

test('every catalog app is covered, except tiles that are another app\u2019s screen', () => {
  const ids = new Set(TRACKED.map((a) => a.id));
  for (const [id, a] of Object.entries(CATALOG)) assert.equal(ids.has(id), !a.trackAs, id);
  assert.ok(ids.has('hive'));
});

test('hive-track.js keeps the same personal apps as the catalog (it is a static file, so it lists them)', () => {
  const src = readFileSync(new URL('../../public/hive-track.js', import.meta.url), 'utf8');
  const listed = JSON.parse(/var PERSONAL = (\[.*?\]);/.exec(src)[1].replace(/'/g, '"'));
  const external = [...PERSONAL_APPS].filter((id) => !CATALOG[id].native);
  assert.deepEqual([...listed].sort(), external.sort());
});

test('a Hive screen of a built-in app belongs to that app', () => {
  assert.equal(nativeOfScreen('app/calendar'), 'calendar');
  assert.equal(nativeOfScreen('app/kitchenhub'), null); // framed apps report for themselves
  assert.equal(nativeOfScreen('home'), null);
  assert.equal(nativeOfScreen('app/calendar/extra'), null);
});

test('coverage flags a quiet app, keeps on-purpose gaps apart, and shows unknown ids', () => {
  const rows = coverage([{ app: 'hive', events: 5, people: 1 }, { app: 'mystery', events: 2, people: 1 }]);
  const get = (id) => rows.find((r) => r.id === id);
  assert.equal(get('hive').state, 'reporting');
  assert.equal(get('kitchenhub').state, 'quiet');
  assert.equal(get('muster').state, 'left-out');
  assert.equal(get('mystery').state, 'unknown');
  assert.equal(rows[0].id, 'mystery'); // gaps first
});
