import test from 'node:test';
import assert from 'node:assert/strict';

test('with nothing in the address, no app gets a return query', async () => {
  const { returnQuery } = await import('./frameReturn.js');
  assert.equal(returnQuery('finances'), '');
  assert.equal(returnQuery('folks'), '');
});
