import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paneable, railOrder, typing } from './deskModel.js';
import { defaultLayout } from './layout.js';
import { CATALOG } from '../config/catalog.js';

const never = () => false;

test('the sidebar lists the dock first, then every other app once', () => {
  const { pinned, groups, numbered } = railOrder(defaultLayout());
  assert.deepEqual(pinned, ['board', 'kitchenhub', 'wander', 'learnleaf']);
  const all = [...pinned, ...groups.flatMap((g) => g.apps)];
  assert.equal(new Set(all).size, all.length, 'no app twice');
  assert.deepEqual([...all].sort(), Object.keys(CATALOG).sort(), 'every app, even ones not on the home screen');
  assert.equal(numbered.length, 9);
  assert.deepEqual(numbered.slice(0, 4), pinned);
});

test('only framed apps with an address can share the screen', () => {
  assert.equal(paneable('kitchenhub', never), true);
  assert.equal(paneable('board', never), true, 'Hive tool');
  assert.equal(paneable('brain', never), true, 'Hive tool');
  assert.equal(paneable('settings', (id) => id === 'settings'), false, 'Settings is a sheet, in a tab or not');
  assert.equal(paneable('settings', never), false, 'Settings is a sheet');
  assert.equal(paneable('kitchenhub', (id) => id === 'kitchenhub'), false, 'opens in its own tab');
  assert.equal(paneable('nope', never), false);
});

test('shortcuts stay out of the way while typing', () => {
  assert.equal(typing({ target: { tagName: 'INPUT' } }), true);
  assert.equal(typing({ target: { tagName: 'TEXTAREA' } }), true);
  assert.equal(typing({ target: { tagName: 'DIV', isContentEditable: true } }), true);
  assert.equal(typing({ target: { tagName: 'BUTTON' } }), false);
});

test('the sidebar leaves out apps a household screen may not show', () => {
  const apps = Object.keys(CATALOG).filter((id) => !CATALOG[id].screenHidden);
  const { pinned, groups } = railOrder(defaultLayout(), apps);
  const shown = [...pinned, ...groups.flatMap((g) => g.apps)];
  assert.deepEqual([...shown].sort(), [...apps].sort());
});
