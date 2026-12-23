import assert from 'node:assert/strict';
import { test } from 'node:test';
import { wantsAssistant } from './askIntent.js';

test('questions and changes go to the assistant, plain adds do not', () => {
  for (const t of ['What is due Friday', 'when are we both free next week?', 'Move the hay tasks to Monday', 'find a time with Katy', 'remember Mom is Linda']) assert.ok(wantsAssistant(t), t);
  for (const t of ['buy hay tomorrow', 'lunch Fri 12 with Mom', 'Walmart, gas, CVS', 'Call vet', '']) assert.ok(!wantsAssistant(t), t);
});
