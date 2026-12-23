// public/hive-track.js in a pretend browser: what it sends, and what it never sends.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';

const SRC = readFileSync(new URL('../../public/hive-track.js', import.meta.url), 'utf8');

function browser({ framed = true } = {}) {
  const listeners = {};
  const target = () => ({ addEventListener: (t, f) => { (listeners[t] ||= []).push(f); }, removeEventListener() {} });
  const posted = [];
  const win = Object.assign(target(), {
    innerWidth: 400, innerHeight: 800, scrollY: 0, matchMedia: () => ({ matches: true }),
    location: { pathname: '/recipes', hash: '', origin: 'https://kitchen.example' },
    history: { pushState() {}, replaceState() {} }, performance: { getEntriesByType: () => [] },
    crypto: webcrypto, URL, getComputedStyle: () => ({ cursor: 'auto' }), setTimeout, clearTimeout,
  });
  win.window = win;
  win.parent = framed ? { postMessage: (m, o) => posted.push({ m, o }) } : win;
  win.document = Object.assign(target(), {
    currentScript: { src: 'https://hive.example/hive-track.js' },
    documentElement: { scrollHeight: 800 }, body: { scrollHeight: 800 }, visibilityState: 'visible',
  });
  vm.createContext(win);
  vm.runInContext(SRC, win);
  const fire = (type, ev) => (listeners[type] || []).forEach((f) => f(ev));
  const events = () => posted.flatMap((p) => p.m.batch.events);
  return { t: win.hiveTrack, fire, posted, events };
}

const button = (attrs) => {
  const el = { tagName: 'BUTTON', getAttribute: (k) => attrs[k] ?? null, closest: (s) => (s.includes('data-private') || (s.includes('data-counter') && attrs['data-counter'] == null) ? null : el) };
  return el;
};

test('sends batches to Hive through the frame, from the script’s own address', () => {
  const b = browser();
  b.t.start({ app: 'kitchenhub' });
  b.fire('click', { target: button({ 'data-track': 'add-to-list' }), clientX: 200, clientY: 400 });
  b.t.stop();
  assert.equal(b.posted[0].o, 'https://hive.example');
  assert.equal(b.posted[0].m.type, 'hive:usage');
  const tap = b.events().find((e) => e.kind === 'tap');
  assert.deepEqual([tap.target, tap.x, tap.y], ['add-to-list', 50, 50]);
});

test('personal apps never send labels, only data-track names', () => {
  const b = browser();
  b.t.start({ app: 'journal' });
  b.fire('click', { target: button({ 'aria-label': 'Dear diary' }), clientX: 1, clientY: 1 });
  b.fire('click', { target: button({ 'data-track': 'Save Entry' }), clientX: 300, clientY: 300 });
  b.fire('click', { target: button({ 'data-track': 'save-entry' }), clientX: 100, clientY: 600 });
  b.t.stop();
  assert.deepEqual(b.events().filter((e) => e.kind === 'tap').map((e) => e.target), [null, null, 'save-entry']);
});

test('a field edit says that it changed, never what it says', () => {
  const b = browser();
  b.t.start({ app: 'kitchenhub' });
  const field = { tagName: 'INPUT', type: 'text', value: '', matches: () => true, getAttribute: (k) => ({ name: 'servings' })[k] ?? null, closest: () => null };
  b.fire('focusin', { target: field });
  field.value = 'my secret value';
  b.fire('focusout', { target: field });
  b.t.stop();
  const sent = JSON.stringify(b.posted);
  assert.equal(sent.includes('my secret value'), false);
  const e = b.events().find((x) => x.kind === 'field');
  assert.deepEqual([e.target, e.detail], ['servings', 'edited']);
});

test('password fields are skipped', () => {
  const b = browser();
  b.t.start({ app: 'kitchenhub' });
  const field = { tagName: 'INPUT', type: 'password', value: '', matches: () => true, getAttribute: () => null, closest: () => null };
  b.fire('focusin', { target: field });
  field.value = 'hunter2';
  b.fire('focusout', { target: field });
  b.t.stop();
  assert.equal(b.events().some((e) => e.kind === 'field'), false);
});

test('three fast taps in one spot are a rage tap', () => {
  const b = browser();
  b.t.start({ app: 'kitchenhub' });
  const save = button({ 'data-track': 'save' });
  for (let i = 0; i < 3; i++) b.fire('click', { target: save, clientX: 100, clientY: 100 });
  b.t.stop();
  assert.equal(b.events().filter((e) => e.kind === 'rage_tap').length, 1);
});

test('counter buttons can be tapped fast without being a rage tap', () => {
  const b = browser();
  b.t.start({ app: 'kitchenhub' });
  const plus = button({ 'data-counter': '' });
  for (let i = 0; i < 4; i++) b.fire('click', { target: plus, clientX: 100, clientY: 100 });
  b.t.stop();
  assert.equal(b.events().filter((e) => e.kind === 'rage_tap').length, 0);
});

test('screens carry where they came from and how long', () => {
  const b = browser();
  b.t.start({ app: 'kitchenhub' });
  b.t.screen('Meal plan');
  b.t.stop();
  const screens = b.events().filter((e) => e.kind === 'screen');
  assert.deepEqual(screens.map((s) => [s.screen, s.prev]), [['/recipes', null], ['Meal plan', '/recipes']]);
  assert.ok(screens.every((s) => typeof s.ms === 'number'));
});

test('outside Hive with no token, nothing is sent', () => {
  const b = browser({ framed: false });
  b.t.start({ app: 'kitchenhub' });
  b.fire('click', { target: button({ 'data-track': 'x' }), clientX: 1, clientY: 1 });
  b.t.stop();
  assert.equal(b.posted.length, 0);
});

test('device from screen size and pointer', () => {
  const { t } = browser();
  assert.equal(t._.deviceOf(1200, 800, false), 'desktop');
  assert.equal(t._.deviceOf(1024, 768, true), 'tablet');
  assert.equal(t._.deviceOf(390, 844, true), 'phone');
});

const node = (tagName, kids = [], attrs = {}) => ({ nodeType: 1, tagName, childNodes: kids, getAttribute: (k) => attrs[k] ?? null });
const text = (v) => ({ nodeType: 3, nodeValue: v });

test('a tap is named by its first text, never a badge, blurb or menu choices run together', () => {
  const b = browser();
  b.t.start({ app: 'kitchenhub' });
  const tap = (kids) => {
    const el = { ...node('BUTTON', kids), closest: (s) => (s.includes('data-private') || s.includes('data-counter') ? null : el) };
    b.fire('click', { target: el, clientX: 10, clientY: 10 });
  };
  tap([node('svg', [text('icon')]), text('  '), node('SPAN', [text('Needs you')]), node('SPAN', [text('7')])]);
  tap([node('SPAN', [text('Insights')]), node('SPAN', [text('Which screens and buttons get used')])]);
  tap([node('SELECT', [node('OPTION', [text('Every app')])]), node('SPAN', [text('App')])]);
  b.t.stop();
  assert.deepEqual(b.events().filter((e) => e.kind === 'tap').map((e) => e.target), ['Needs you', 'Insights', 'App']);
});

test('an app that names its own screens ignores address changes in between', () => {
  const b = browser();
  let name = 'home';
  b.t.start({ app: 'hive', screen: () => name });
  name = 'app/kitchenhub';
  b.t.screen(name);
  b.fire('popstate', {}); // Hive moving history as it opens the app
  return new Promise((r) => setTimeout(r, 5)).then(() => {
    b.t.stop();
    const ev = b.events();
    assert.equal(ev.filter((e) => e.kind === 'back').length, 0);
    assert.deepEqual(ev.filter((e) => e.kind === 'screen').map((e) => e.screen), ['home', 'app/kitchenhub']);
  });
});
