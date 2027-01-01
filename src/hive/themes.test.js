import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CATEGORIES, THEMES, TV_THEMES, contrast, themeFor, themeForFrame, themeId } from './themes.js';

// The two families' own values, which a theme's vars sit on top of.
const css = readFileSync(new URL('../styles/tokens.css', import.meta.url), 'utf8');
const block = (selector) => {
  const at = css.indexOf(`${selector} {`);
  return Object.fromEntries([...css.slice(at, css.indexOf('\n}', at)).matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]]));
};
const light = block('\n:root:not([data-world])'), dark = block('\n:root:not([data-world]).dark'), world = block('\n:root[data-world]');

test('every theme is in a category, and every category has one', () => {
  const cats = CATEGORIES.map(([k]) => k);
  for (const [id, t] of Object.entries(THEMES)) assert.ok(cats.includes(t.category), id);
  for (const c of cats) assert.ok(Object.values(THEMES).some((t) => t.category === c), c);
});

test('every theme is readable: text 4.5 to 1 on every ground it sits on', () => {
  for (const id of Object.keys(THEMES)) {
    for (const mode of [false, true]) {
      const t = themeFor(id, mode);
      const v = { ...(t.world ? world : { ...light, ...(t.dark ? dark : {}) }), ...t.vars };
      for (const ground of ['--bg', '--surface']) {
        for (const text of ['--ink', '--muted', '--honey', '--late', '--warn', '--ok', '--farm', '--kitchen', '--ahead']) {
          const c = contrast(v[text], v[ground]);
          assert.ok(c >= 4.5, `${id}: ${text} ${v[text]} on ${ground} ${v[ground]} is ${c.toFixed(2)}`);
        }
      }
      for (const [text, ground] of [['--on', '--honey'], ['--badge-fg', '--badge-bg'], ['--farm', '--farm-zone'], ['--kitchen', '--kitchen-zone'], ['--ahead', '--ahead-zone']]) {
        const c = contrast(v[text], v[ground]);
        assert.ok(c >= 4.5, `${id}: ${text} on ${ground} is ${c.toFixed(2)}`);
      }
      if (v['--t-rail']) for (const text of ['--t-rail-ink', '--t-rail-muted']) assert.ok(contrast(v[text], v['--t-rail']) >= 4.5, `${id}: ${text}`);
    }
  }
});

test('only the original follows the light or dark setting; worlds are always night', () => {
  assert.equal(themeFor('classic', true).dark, true);
  assert.equal(themeFor('classic', false).dark, false);
  assert.equal(themeFor('prairie', true).dark, false);
  assert.equal(themeFor('rain', false).dark, true);
  assert.equal(themeFor('gone').id, 'classic');
  assert.equal(themeId('toString'), 'classic');
});

test('a framed app gets Hive’s pictures by their full address', () => {
  const t = themeForFrame(themeFor('ranch'), 'https://hive.example');
  assert.equal(t.vars['--wall-tall'], 'url(https://hive.example/rain/ranch.webp)');
});

test('the TV offers the original and the painted worlds', () => {
  assert.deepEqual(TV_THEMES, ['classic', 'rain', 'ranch', 'sea', 'snow']);
});
