import test from 'node:test';
import assert from 'node:assert/strict';
import { boardsText, callBoard, stepFrom, taskText } from './brainBoards.mjs';

test('each tool sends its step, and only what was given', () => {
  assert.deepEqual(stepFrom('board_take', { board: 'galaxyfarm', agent: 'Moss', format: 'json' }), { do: 'take', board: 'galaxyfarm', agent: 'Moss' });
  assert.deepEqual(stepFrom('board_move', { ref: 'GF-1', agent: 'Moss', step: 'test' }), { do: 'test', ref: 'GF-1', agent: 'Moss' });
  assert.deepEqual(stepFrom('board_move', { ref: 'GF-1', agent: 'Moss', step: 'start' }), { do: 'start', ref: 'GF-1', agent: 'Moss' });
  assert.deepEqual(stepFrom('board_set', { board: 'hive', paused: false }), { do: 'board', board: 'hive', paused: false });
});

test("an agent's tool cannot approve, and an approval needs the person's words", () => {
  assert.match(stepFrom('board_move', { ref: 'GF-1', agent: 'Moss', step: 'approve' }).error, /needs a step/);
  assert.match(stepFrom('board_answer', { ref: 'GF-1', step: 'approve', words: ' ' }).error, /own words/);
  assert.match(stepFrom('board_answer', { ref: 'GF-1', step: 'live', words: 'ok' }).error, /needs a step/);
  assert.deepEqual(stepFrom('board_answer', { ref: 'GF-1', step: 'approve', words: 'love it', agent: 'Moss', by: 'Moss' }), { do: 'approve', ref: 'GF-1', words: 'love it' });
  assert.match(stepFrom('board_move', { ref: 'GF-1', agent: 'M', step: 'ready', link: 'javascript:x' }).error, /https/);
});

test('boards read top first, with what waits for the person before the rest', () => {
  const t = (n, col, more) => ({ ref: `GF-${n}`, title: `Task ${n}`, col, ...more });
  const s = boardsText([{ key: 'galaxyfarm', name: 'GalaxyFarm', paused: true, tasks: [...[1, 2, 3, 4, 5, 6, 7].map((n) => t(n, 'backlog')), t(8, 'for_you', { agent: 'Moss' })] }]);
  assert.match(s, /^GalaxyFarm \(galaxyfarm\) PAUSED\nFor you \(1\)\n- GF-8 Task 8, Moss \[waits for the person\]\nBacklog \(7\)/);
  assert.match(s, /and 2 more/);
  assert.match(boardsText([], 'nope'), /no board called nope/);
});

test('a page gets JSON; a refused rule reaches the agent in its own words', async () => {
  const text = (t, isError) => ({ t, isError });
  const calls = [];
  const rpc = async (fn, args) => { calls.push([fn, args]); return fn === 'key_boards' ? [] : { ref: 'GF-1', title: 'A', col: 'doing', agent: 'Moss' }; };
  assert.equal((await callBoard('board_list', { format: 'json' }, { rpc, h: 'H', text })).t, '[]');
  assert.deepEqual(calls[0], ['key_boards', { key_hash: 'H', only_board: null }]);
  assert.match((await callBoard('board_take', { ref: 'GF-1', agent: 'Moss' }, { rpc, h: 'H', text })).t, /GF-1 A: Doing, Moss\nNext: build it/);
  assert.match(taskText({ none: true, name: 'Hive', backlog: 0 }), /Nothing in the backlog of Hive/);
  assert.match(taskText({ ref: 'GF-1', title: 'A', col: 'todo', agent: 'Moss' }), /To do, Moss\nYou claimed it/);
});
