import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

// FrameAsk is DOM-bound; what must not drift is the message names the kit (hive-kit) sends and listens for.
const src = readFileSync(new URL('./FrameAsk.jsx', import.meta.url), 'utf8');
test('Hive answers hive:ask-open and replies with hive:ask saved', () => {
  assert.match(src, /'hive:ask-open'/);
  assert.match(src, /type: 'hive:ask', v: 1, saved: true/);
  assert.match(src, /e\.origin !== originOf\(app\)/);
});
