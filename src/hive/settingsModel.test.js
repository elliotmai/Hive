import test from 'node:test';
import assert from 'node:assert/strict';
import { NIGHT_CHOICES, hourText, searchSettings } from './settingsModel.js';
import { isNight } from '../context/night.js';

test('hours read like speech', () => {
  assert.equal(hourText(0), '12 am');
  assert.equal(hourText(12), 'noon');
  assert.equal(hourText(22), '10 pm');
  assert.equal(NIGHT_CHOICES[0][0], 'none');
});

test('night runs from the hour until 6 am', () => {
  assert.equal(isNight(22, 22), true);
  assert.equal(isNight(3, 22), true);
  assert.equal(isNight(6, 22), false);
  assert.equal(isNight(21, 22), false);
  assert.equal(isNight(12, null), false);
});

test('search finds pages by keyword, titles first', () => {
  const r = searchSettings('ntfy');
  assert.equal(r[0].id, 'notify');
  assert.equal(searchSettings('invite')[0].id, 'household');
  assert.equal(searchSettings('google')[0].kind, 'page');
  assert.deepEqual(searchSettings('   '), []);
});

test('search only offers what is shown', () => {
  assert.equal(searchSettings('ntfy', { pages: ['device'] }).length, 0);
  assert.ok(searchSettings('dark', { pages: [], sentences: ['theme'] }).some((h) => h.id === 's:theme'));
  assert.ok(!searchSettings('quiet', { pages: [], sentences: ['theme'] }).some((h) => h.id === 's:quiet'));
});

test('every typed word must match', () => {
  assert.equal(searchSettings('wallpaper zebra').length, 0);
  assert.equal(searchSettings('wall')[0].id, 'look');
});
