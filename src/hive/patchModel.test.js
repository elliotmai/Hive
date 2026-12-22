import test from 'node:test';
import assert from 'node:assert/strict';
import { accountLabel, cablePath, checkedText, feedsText, isRanch, layoutCables, linksOf } from './patchModel.js';

const me = { id: 'a', email: 'alex.okafor@gmail.com', status: 'ok', calendar_on: true, tasks_on: true, share_household: false };
const ranch = { id: 'r', email: 'ranch@flyingdoublemranch.com', status: 'ok', calendar_on: true, tasks_on: false, share_household: true };
const text = (parts) => parts.map((p) => p.text).join('');

test('an account reads as its first name and its domain', () => {
  assert.deepEqual(accountLabel('alex.okafor@gmail.com'), { name: 'Alex', sub: 'gmail.com' });
  assert.deepEqual(accountLabel('RANCH@flyingdoublemranch.com'), { name: 'Ranch', sub: 'flyingdoublemranch.com' });
  assert.equal(isRanch(' Ranch@FlyingDoubleMRanch.com '), true);
  assert.equal(isRanch('alex@gmail.com'), false);
});

test('a cable exists for each switch that is on', () => {
  assert.deepEqual(linksOf([me, ranch]).map((l) => l.key), ['a|calendar', 'a|tasks', 'r|calendar', 'r|house']);
  assert.deepEqual(linksOf([]), []);
});

test('the sentence names what an account feeds and who can see it', () => {
  assert.equal(text(feedsText({ k: 'src', id: 'a' }, [me, ranch], ['Dana', 'Sam'])), 'Alex feeds Calendar and Tasks. Only you see it.');
  assert.equal(text(feedsText({ k: 'src', id: 'r' }, [me, ranch], ['Dana', 'Sam'])), 'Ranch feeds Calendar and Household. Dana and Sam can see it.');
  assert.equal(text(feedsText({ k: 'src', id: 'a' }, [{ ...me, calendar_on: false, tasks_on: false }])), 'Alex isn’t plugged into anything yet. Tap a tool to plug it in.');
  assert.equal(text(feedsText({ k: 'src', id: 'a' }, [{ ...me, status: 'reconnect' }])), 'Alex needs linking again before it can feed anything.');
});

test('the sentence for a tool lists the accounts that feed it', () => {
  assert.equal(text(feedsText({ k: 'tool', id: 'calendar' }, [me, ranch])), 'Calendar shows Alex and Ranch.');
  assert.equal(text(feedsText({ k: 'tool', id: 'tasks' }, [me, ranch])), 'Tasks shows Alex.');
  assert.equal(text(feedsText({ k: 'tool', id: 'house' }, [me, ranch], ['Dana'])), 'Dana can see Ranch.');
  assert.equal(text(feedsText({ k: 'tool', id: 'house' }, [me])), 'Nothing is shared with your household yet. Tap an account to share it.');
  assert.match(text(feedsText(null, [me])), /Tap an account or a tool/);
  assert.match(text(feedsText(null, [])), /No Google account is linked/);
});

test('cables leave straight down and arrive straight down', () => {
  assert.equal(cablePath(10, 0, 110, 100), 'M10.0 0.0 C10.0 60.0 110.0 40.0 110.0 100.0');
});

test('cables into one tool fan out, and every account gets one plug', () => {
  const links = linksOf([me, ranch]);
  const { cables, plugs } = layoutCables(links, { a: { x: 50, y: 0 }, r: { x: 250, y: 0 } }, { calendar: { x: 100, y: 200 }, tasks: { x: 200, y: 200 }, house: { x: 300, y: 200 } });
  assert.equal(cables.length, 4);
  const cal = cables.filter((c) => c.t === 'calendar');
  assert.notEqual(cal[0].end.x, cal[1].end.x);
  assert.equal(plugs.filter((p) => p.key.startsWith('s:')).length, 2);
  assert.equal(plugs.length, 6);
  assert.equal(layoutCables(links, {}, {}).cables.length, 0);
});

test('checked text says when, and falls back to plain Working', () => {
  assert.equal(checkedText(null), 'Working.');
  assert.match(checkedText(new Date().toISOString()), /^Working\. Checked /);
});
