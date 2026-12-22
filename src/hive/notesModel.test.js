import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bodyLines, filterNotes, labelsIn, parseNoteSmart, progressOf, sortNotes, toggleChecklist, toggleLine } from './notesModel.js';

const BODY = 'Shopping\n- [ ] milk\n- [x] eggs\n- [ ] hay';

test('checklist lines are found and ticked', () => {
  const lines = bodyLines(BODY);
  assert.equal(lines[0].box, false);
  assert.deepEqual(lines.filter((l) => l.box).map((l) => [l.text, l.done]), [['milk', false], ['eggs', true], ['hay', false]]);
  assert.match(toggleLine(BODY, 1), /- \[x\] milk/);
  assert.match(toggleLine(BODY, 2), /- \[ \] eggs/);
  assert.equal(toggleLine(BODY, 0), BODY);
  assert.equal(progressOf(BODY), '1 of 3 done');
  assert.equal(progressOf('just words'), '');
});

test('plain lines become a checklist and back', () => {
  const list = toggleChecklist('milk\neggs\n\nhay');
  assert.equal(list, '- [ ] milk\n- [ ] eggs\n\n- [ ] hay');
  assert.equal(toggleChecklist(list), 'milk\neggs\n\nhay');
});

test('search needs every word, and the label and archive filters apply', () => {
  const notes = [
    { id: 1, title: 'Gate codes', body: 'north 1234', labels: ['farm'], archived: false, owner: 'Eli' },
    { id: 2, title: 'Dinner ideas', body: 'tacos', labels: ['kitchen'], archived: false, owner: 'Mom' },
    { id: 3, title: 'Old', body: 'x', labels: [], archived: true, owner: 'Eli' },
  ];
  assert.deepEqual(filterNotes(notes, { query: 'gate north' }).map((n) => n.id), [1]);
  assert.deepEqual(filterNotes(notes, { label: 'kitchen' }).map((n) => n.id), [2]);
  assert.deepEqual(filterNotes(notes, { query: 'mom' }).map((n) => n.id), [2]);
  assert.deepEqual(filterNotes(notes, { archived: true }).map((n) => n.id), [3]);
  assert.deepEqual(labelsIn(notes), ['farm', 'kitchen']);
});

test('pinned notes come first, then the newest', () => {
  const out = sortNotes([{ id: 'a', pinned: false, updated_at: '2026-12-03' }, { id: 'b', pinned: true, updated_at: '2026-12-01' }, { id: 'c', pinned: false, updated_at: '2026-12-04' }]);
  assert.deepEqual(out.map((n) => n.id), ['b', 'c', 'a']);
});

test('smart add makes a note from one typed line', () => {
  assert.deepEqual(parseNoteSmart('gate code: 4417 #Farm'), { title: 'gate code', body: '4417', labels: ['farm'], pinned: false, shared: false, found: ['Title and body', '#farm'] });
  const l = parseNoteSmart('list groceries: milk, eggs, bread !pin @household');
  assert.equal(l.title, 'groceries');
  assert.equal(l.body, '- [ ] milk\n- [ ] eggs\n- [ ] bread');
  assert.ok(l.pinned && l.shared);
  assert.deepEqual([parseNoteSmart('packing ideas').title, parseNoteSmart('packing ideas').body], ['packing ideas', '']);
  assert.equal(parseNoteSmart('   ').title, '');
});

test('the board keeps placed notes and fills free cells around them, pinned first', async () => {
  const { layoutBoard, NOTE_W, GAP, EDGE, columnsFor, paperOf, tiltOf, tidyMoves } = await import('./notesModel.js');
  const notes = [
    { id: 'a', pinned: false, updated_at: '2026-12-01', board_x: EDGE, board_y: EDGE },
    { id: 'b', pinned: false, updated_at: '2026-12-03' },
    { id: 'c', updated_at: '2026-12-02', pinned: true },
  ];
  const out = Object.fromEntries(layoutBoard(notes, { columns: 2 }).map((i) => [i.note.id, i]));
  assert.deepEqual([out.a.x, out.a.y, out.a.placed], [EDGE, EDGE, true]);
  assert.deepEqual([out.c.x, out.c.y], [EDGE + NOTE_W + GAP, EDGE], 'pinned goes first, in the first free cell');
  assert.equal(out.b.x, EDGE, 'next free cell is the second row');
  assert.ok(out.b.y > EDGE);
  const spots = layoutBoard([{ id: 'z' }], { spots: { z: { x: 300, y: 9 } } });
  assert.deepEqual([spots[0].x, spots[0].y], [300, 9]);
  assert.equal(columnsFor(390), 2);
  assert.equal(columnsFor(100), 1);
  assert.equal(paperOf({ id: 'q', color: 'sky' }), 'sky');
  assert.equal(paperOf({ id: 'q' }), paperOf({ id: 'q' }));
  assert.ok(Math.abs(tiltOf('q')) <= 3);
  const t = tidyMoves([{ id: 'a', board_x: 5, board_y: 6, mine: true }, { id: 'x', mine: false }]);
  assert.deepEqual(t, { moves: [{ id: 'a', x: null, y: null }], undo: [{ id: 'a', x: 5, y: 6 }] });
});

test('the drawer shows the open drawer, pinned first, and lists drawers by use', async () => {
  const { drawerCards, drawersOf, cardOf, PAPER_NAMES } = await import('./notesModel.js');
  const notes = [
    { id: 'a', title: 'Hay', body: '- [ ] order\n- [x] call', labels: ['farm'], pinned: false, updated_at: '2026-12-02', mine: true, owner: 'Eli' },
    { id: 'b', title: 'Gate', body: 'code 4417', labels: ['farm', 'house'], pinned: true, updated_at: '2026-12-01', mine: true, owner: 'Eli' },
    { id: 'c', title: 'Old', body: '', labels: ['house'], archived: true, updated_at: '2026-11-01', mine: true, owner: 'Eli' },
    { id: 'd', title: 'Tacos', body: 'friday', labels: [], pinned: false, updated_at: '2026-12-03', mine: false, owner: 'Dana' },
  ];
  assert.deepEqual(drawerCards(notes).map((n) => n.id), ['b', 'd', 'a']);
  assert.deepEqual(drawerCards(notes, { label: 'farm' }).map((n) => n.id), ['b', 'a']);
  assert.deepEqual(drawersOf(notes).map((d) => [d.key, d.count]), [['', 3], ['farm', 2], ['house', 1]]);
  const list = cardOf(notes[0]);
  assert.equal(list.list, true);
  assert.deepEqual(list.lines, [{ t: 'order', box: true, done: false }, { t: 'call', box: true, done: true }]);
  assert.equal(list.color, 'yellow');
  const theirs = cardOf(notes[3]);
  assert.equal(theirs.who.i, 'D');
  assert.equal(theirs.list, false);
  assert.equal(theirs.body, 'friday');
  assert.equal(cardOf({ id: 'z', body: 'just words\nmore', labels: [] }).title, 'just words');
  assert.equal(PAPER_NAMES.yellow, 'Ivory');
});
