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
