import { test } from 'node:test';
import assert from 'node:assert/strict';
import { birthdaysFrom, isSourceCalendar, nameFromTitle, plan } from './folksBirthdays.mjs';

test('names come out of birthday titles', () => {
  assert.equal(nameFromTitle('Sam Lee’s birthday'), 'Sam Lee');
  assert.equal(nameFromTitle("Mom's Birthday"), 'Mom');
  assert.equal(nameFromTitle('🎂 Birthday: Ana Ruiz'), 'Ana Ruiz');
  assert.equal(nameFromTitle('Jo Park birthday (40th)'), 'Jo Park');
  assert.equal(nameFromTitle('Dentist'), '');
  assert.equal(nameFromTitle('Dentist', { source: true }), 'Dentist');
  assert.equal(nameFromTitle('Birthday party planning'), '');
});

test('source calendars are Birthdays, birthday-named, or NH', () => {
  assert.ok(isSourceCalendar({ id: 'addressbook#contacts@group.v.calendar.google.com', name: 'x' }));
  assert.ok(isSourceCalendar({ id: 'a', name: 'NH' }));
  assert.ok(isSourceCalendar({ id: 'a', name: 'Family birthdays' }));
  assert.ok(!isSourceCalendar({ id: 'a', name: 'Work' }));
});

test('only all-day events count, once per person and day', () => {
  const ev = [
    { title: 'Sam’s birthday', allDay: true, start: '2027-03-04' },
    { title: 'Sam’s birthday', allDay: true, start: '2027-03-04' },
    { title: 'Sam’s birthday dinner', allDay: false, start: '2027-03-04T18:00:00-06:00' },
  ];
  assert.deepEqual(birthdaysFrom(ev, { source: false }), [{ name: 'Sam', month: 3, day: 4 }]);
});

test('plan: match by name, never double, keep existing birthdays', () => {
  const people = [{ id: 'p1', name: 'Sam Lee' }, { id: 'p2', name: 'Ana Ruiz' }];
  const dates = [{ person_id: 'p2', kind: 'birthday', month: 1, day: 1 }];
  const found = [
    { name: 'sam lee', month: 3, day: 4 },
    { name: 'Ana Ruiz', month: 5, day: 6 },
    { name: 'Jo Park', month: 7, day: 8 },
    { name: 'Jo Park', month: 7, day: 8 },
  ];
  const steps = plan(found, people, dates);
  assert.deepEqual(steps.map((s) => s.do), ['date', 'skip', 'person']);
  assert.equal(steps[0].person.id, 'p1');
});

test('plan: a first name alone matches the one person with it', () => {
  const steps = plan([{ name: 'Sam', month: 3, day: 4 }], [{ id: 'p1', name: 'Sam Lee' }], []);
  assert.equal(steps[0].do, 'date');
  const two = plan([{ name: 'Sam', month: 3, day: 4 }], [{ id: 'p1', name: 'Sam Lee' }, { id: 'p2', name: 'Sam Roe' }], []);
  assert.equal(two[0].do, 'person');
});

test('vcf: birthdays with and without a year, folded lines', async () => {
  const { birthdaysFromVcf } = await import('./folksBirthdays.mjs');
  const vcf = ['BEGIN:VCARD', 'VERSION:3.0', 'N:Lee;Sam;;;', 'FN:Sam Lee', 'BDAY:1990-03-04', 'END:VCARD',
    'BEGIN:VCARD', 'FN:Ana', ' Ruiz', 'BDAY;value=date:--0506', 'END:VCARD',
    'BEGIN:VCARD', 'FN:No Day', 'END:VCARD'].join('\r\n');
  assert.deepEqual(birthdaysFromVcf(vcf), [{ name: 'Sam Lee', month: 3, day: 4 }, { name: 'AnaRuiz', month: 5, day: 6 }]);
});
