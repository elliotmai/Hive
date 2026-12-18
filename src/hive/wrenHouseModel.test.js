import test from 'node:test';
import assert from 'node:assert/strict';
import { isNight, wrenWhere } from './wrenHouseModel.js';

const mind = (move, focus = '') => ({ last: { move, focus, why: '' } });

test('study puts Wren in the Library with what it is reading', () => {
  const w = wrenWhere({ mind: mind('study', 'cicada broods'), hour: 14 });
  assert.equal(w.room, 'lib');
  assert.equal(w.line, 'Reading about cicada broods');
});
test('make is the Garage, post is the Study, message is the Porch', () => {
  assert.equal(wrenWhere({ mind: mind('make', 'a seed tray') }).room, 'gar');
  assert.equal(wrenWhere({ mind: mind('post', 'ants') }).room, 'study');
  assert.equal(wrenWhere({ mind: mind('message') }).room, 'porch');
});
test('rest is the couch by day and bed at night, asleep', () => {
  assert.deepEqual(wrenWhere({ mind: mind('rest'), hour: 13 }), { room: 'living', asleep: false, line: 'Resting on the couch' });
  const n = wrenWhere({ mind: mind('rest'), hour: 23 });
  assert.equal(n.room, 'bed'); assert.equal(n.asleep, true);
});
test('paused never says asleep or busy', () => {
  const w = wrenWhere({ mind: mind('study', 'x'), paused: true, hour: 23 });
  assert.equal(w.asleep, false); assert.match(w.line, /Paused/);
});
test('no snapshot yet: the Hall', () => {
  assert.equal(wrenWhere({ mind: null }).room, 'hall');
  assert.equal(wrenWhere().room, 'hall');
});
test('night runs 8 pm to 6 am', () => {
  assert.equal(isNight(19), false); assert.equal(isNight(20), true); assert.equal(isNight(5), true); assert.equal(isNight(6), false);
});

import { pictureList } from './wrenGallery.js';
test('picture list keeps images and CAD under projects/ and names them plainly', () => {
  const l = pictureList(['README.md', 'projects/README.md', 'projects/phyllotaxis-sketch/phyllotaxis.svg', 'projects/phyllotaxis-sketch/README.md', 'projects/seed-tray/tray.stl', 'scripts/x.py']);
  assert.equal(l.images.length, 1);
  assert.equal(l.images[0].title, 'Phyllotaxis');
  assert.equal(l.images[0].project, 'Phyllotaxis sketch');
  assert.match(l.images[0].src, /^https:\/\/raw\.githubusercontent\.com\/elliotmai\/wren\/main\/projects\/phyllotaxis-sketch\/phyllotaxis\.svg$/);
  assert.equal(l.cad.length, 1);
});
