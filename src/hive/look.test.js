import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LOOK, WALLPAPERS, fromSaved, gridFor, wallOf, wallsFor } from './look.js';

const look = { cols: 'auto', iconSize: 'm', labels: true, density: 'comfortable' };

test('rows and columns depend on the size class, not exact pixels', () => {
  const a = gridFor(390, 700, look), b = gridFor(390, 640, look), c = gridFor(430, 760, look);
  assert.deepEqual([a.cols, a.rows], [4, 6]);
  assert.deepEqual([b.cols, b.rows], [4, 6]);
  assert.deepEqual([c.cols, c.rows], [4, 6]);
  assert.ok(b.icon <= a.icon); // a shorter screen shrinks icons, not rows
});

test('a chosen column count wins; a very short screen drops rows', () => {
  assert.equal(gridFor(390, 700, { ...look, cols: '5' }).cols, 5);
  assert.ok(gridFor(800, 200, look).rows < 5);
});

test('a saved look keeps its wallpaper; a painting saved before themes means Rain City', () => {
  for (const w of Object.keys(WALLPAPERS)) assert.equal(fromSaved({ theme: 'classic', wallpaper: w }).wallpaper, w);
  assert.equal(fromSaved({ wallpaper: 'barn' }).theme, undefined); // the original look, as it was
  assert.deepEqual(fromSaved({ wallpaper: 'roofs' }), { wallpaper: 'roofs', theme: 'rain' });
  assert.deepEqual(fromSaved({ wallpaper: 'city' }), { wallpaper: 'own', theme: 'rain' });
  assert.equal(fromSaved({ wallpaper: 'photo' }).wallpaper, 'photo');
  assert.deepEqual(fromSaved({ theme: 'gone', wallpaper: 'gone' }), { theme: 'classic', wallpaper: 'own' });
});

test('the wall: the theme’s own unless one was chosen; a painted world never gets a light one', () => {
  const at = (l, dark = false, photo = null) => wallOf({ ...DEFAULT_LOOK, ...l }, photo, dark);
  assert.equal(at({}).dark, false);
  assert.equal(at({}, true).dark, true);
  assert.equal(at({ theme: 'snow' }).name, 'Snow village');
  assert.equal(at({ theme: 'snow', wallpaper: 'comb' }).name, 'Snow village');
  assert.equal(at({ theme: 'snow', wallpaper: 'barn' }).name, 'Barn');
  assert.equal(at({ wallpaper: 'roofs' }).painted, true);
  assert.equal(at({ wallpaper: 'photo' }, false, { dataUrl: 'x', dark: true }).dark, true);
  assert.ok(wallsFor({ theme: 'classic' }).flatMap(([, l]) => l).length === Object.keys(WALLPAPERS).length);
  assert.ok(wallsFor({ theme: 'rain' }).flatMap(([, l]) => l).every(([, w]) => w.dark));
});
