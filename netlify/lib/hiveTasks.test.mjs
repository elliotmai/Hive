import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seal } from './finances.mjs';
import { TaskError, readOwner, createTask, syncAccount, deleteTask, pull, push, syncAll, taskFields } from './hiveTasks.mjs';

process.env.HIVE_SIGNING_KEY = 'test-signing-key-for-tasks';
process.env.GOOGLE_CLIENT_SECRET = 'test-secret';
const ACC = { id: 'acc-1', email: 'eli@gmail.com' };
const json = (body, ok = true, status = 200) => ({ ok, status, json: async () => body });

/** A fake Google Tasks: one list "L1", tasks by id; every call is kept in `seen`. */
function google(tasks = []) {
  const state = { tasks: [...tasks], seen: [], next: 1 };
  const f = async (url, init = {}) => {
    const u = String(url);
    const method = init.method || 'GET';
    state.seen.push(`${method} ${u.replace('https://www.googleapis.com/tasks/v1', '')}`);
    if (u.includes('oauth2.googleapis.com/token')) return json({ access_token: 'at' });
    if (u.includes('/users/@me/lists')) return json({ items: [{ id: 'L1' }] });
    const m = u.match(/lists\/([^/]+)\/tasks(?:\/([^?]+))?/);
    if (method === 'POST') { const t = { id: `g${state.next++}`, updated: new Date().toISOString(), ...JSON.parse(init.body) }; state.tasks.push(t); return json(t); }
    if (method === 'PATCH') { const t = state.tasks.find((x) => x.id === decodeURIComponent(m[2])); Object.assign(t, JSON.parse(init.body), { updated: new Date().toISOString() }); return json(t); }
    if (method === 'DELETE') { state.tasks = state.tasks.filter((x) => x.id !== decodeURIComponent(m[2])); return json({}); }
    return json({ items: state.tasks });
  };
  return Object.assign(f, { state });
}

/** An in-memory tasks.items that answers the statements hiveTasks.mjs makes. */
function store(rows = []) {
  const db = { rows: rows.map((r) => ({ deleted: false, done: false, notes: '', due: null, updated_at: new Date(1000), synced_at: null, google_id: null, list_id: null, account_id: ACC.id, ...r })) };
  const tx = (strings, ...v) => {
    const sql = strings.join('?').replace(/\s+/g, ' ');
    const find = (id) => db.rows.find((r) => r.id === id);
    if (/select id, title, notes, due, done, list_id, google_id, deleted from tasks.items where account_id/.test(sql)) {
      return Promise.resolve(db.rows.filter((r) => r.account_id === v[0] && (!r.google_id || !r.synced_at || r.updated_at > r.synced_at)));
    }
    if (/update tasks.items set google_id/.test(sql)) { Object.assign(find(v[2]), { google_id: v[0], list_id: v[1], synced_at: new Date() }); return Promise.resolve([]); }
    if (/update tasks.items set synced_at = clock_timestamp\(\) where id/.test(sql)) { find(v[0]).synced_at = new Date(); return Promise.resolve([]); }
    if (/delete from tasks.items where id/.test(sql)) { db.rows = db.rows.filter((r) => r.id !== v[0]); return Promise.resolve([]); }
    if (/select id, google_id, title, updated_at, synced_at from tasks.items where account_id/.test(sql)) {
      return Promise.resolve(db.rows.filter((r) => r.account_id === v[0] && r.google_id));
    }
    if (/insert into tasks.items \(title, notes, due, done, done_at, account_id/.test(sql)) {
      db.rows.push({ id: `l${db.rows.length + 1}`, title: v[0], notes: v[1], due: v[2], done: v[3], done_at: v[4], account_id: v[5], list_id: v[6], google_id: v[7], synced_at: new Date(), updated_at: new Date(), deleted: false });
      return Promise.resolve([]);
    }
    if (/update tasks.items set title = .*done = .*list_id/.test(sql)) {
      Object.assign(find(v[6]), { title: v[0], notes: v[1], due: v[2], done: v[3], done_at: v[4], list_id: v[5], synced_at: new Date(Date.now() + 5), updated_at: new Date() });
      return Promise.resolve([]);
    }
    if (/insert into tasks.items \(title, notes, due, shared, account_id\)/.test(sql)) {
      db.rows.push({ id: `l${db.rows.length + 1}`, title: v[0], notes: v[1], due: v[2], shared: v[3], account_id: v[4], updated_at: new Date(), deleted: false });
      return Promise.resolve([{ id: `l${db.rows.length}` }]);
    }
    if (/update google.accounts set tasks_syncing_at = clock_timestamp/.test(sql)) { if (db.locked) return Promise.resolve([]); db.locked = true; return Promise.resolve([{ id: ACC.id }]); }
    if (/update google.accounts set tasks_syncing_at = null/.test(sql)) { db.locked = false; return Promise.resolve([]); }
    if (/from google.accounts where id = .* and tasks_on/.test(sql)) return Promise.resolve([{ id: ACC.id, email: ACC.email }]);
    if (/select id, email, status, token_cipher/.test(sql)) return Promise.resolve([{ id: ACC.id, email: ACC.email, status: 'ok', token_cipher: seal('refresh') }]);
    if (/update tasks.items set deleted = true/.test(sql)) { find(v[0]).deleted = true; find(v[0]).updated_at = new Date(); return Promise.resolve([]); }
    if (/select id, account_id, google_id from tasks.items/.test(sql)) return Promise.resolve(db.rows.filter((r) => r.id === v[0]));
    if (/from google.accounts where status = 'ok' and tasks_on/.test(sql)) return Promise.resolve([ACC]);
    return Promise.resolve([]); // last_ok_at updates and the like
  };
  return { db, person: { uid: 'u1', name: 'Eli' }, as: (fn) => fn(tx) };
}

test('task fields are checked', () => {
  assert.throws(() => taskFields({ title: '  ' }), TaskError);
  assert.throws(() => taskFields({ title: 'x', due: 'tomorrow' }), /due date/);
  assert.deepEqual(taskFields({ title: ' Feed ', due: '2026-12-05' }), { title: 'Feed', due: '2026-12-05' });
  assert.deepEqual(taskFields({ done: true }, { partial: true }), { done: true });
});

test('push sends a new task, a change and a delete to Google', async () => {
  const f = google([{ id: 'g9', title: 'old', status: 'needsAction' }]);
  const ctx = store([
    { id: 'a', title: 'New one', due: '2026-12-05' },
    { id: 'b', title: 'Edited', google_id: 'g9', list_id: 'L1', synced_at: new Date(500), updated_at: new Date(900) },
    { id: 'c', title: 'Gone', google_id: 'g8', list_id: 'L1', deleted: true },
  ]);
  const sent = await push(ctx, ACC, 'at', { f });
  assert.equal(sent, 3);
  assert.equal(ctx.db.rows.find((r) => r.id === 'a').google_id, 'g1');
  assert.equal(f.state.tasks.find((t) => t.id === 'g9').title, 'Edited');
  assert.equal(f.state.tasks.find((t) => t.id === 'g1').due, '2026-12-05T00:00:00.000Z');
  assert.ok(!ctx.db.rows.some((r) => r.id === 'c'));
  assert.ok(f.state.seen.some((s) => s.startsWith('DELETE') && s.includes('g8')));
});

test('pull takes new and changed tasks from Google, and leaves a pending Hive change alone', async () => {
  const later = new Date(Date.now() + 60000).toISOString();
  const f = google([
    { id: 'n1', title: 'From Google', notes: 'n', due: '2026-12-09T00:00:00.000Z', status: 'needsAction', updated: later },
    { id: 'k1', title: 'Google changed', status: 'completed', completed: later, updated: later },
    { id: 'p1', title: 'Google also changed', status: 'needsAction', updated: later },
  ]);
  const ctx = store([
    { id: 'k', title: 'Old title', google_id: 'k1', list_id: 'L1', synced_at: new Date(2000), updated_at: new Date(1000) },
    { id: 'p', title: 'Hive edit waiting', google_id: 'p1', list_id: 'L1', synced_at: new Date(2000), updated_at: new Date(3000) },
  ]);
  const took = await pull(ctx, ACC, 'at', { f });
  assert.equal(took, 2);
  const by = (id) => ctx.db.rows.find((r) => r.id === id);
  assert.equal(by('k').title, 'Google changed');
  assert.equal(by('k').done, true);
  assert.equal(by('p').title, 'Hive edit waiting');
  const added = ctx.db.rows.find((r) => r.google_id === 'n1');
  assert.equal(added.due, '2026-12-09');
});

test('creating a task on an account reaches Google right away; a Hive-only one does not', async () => {
  const f = google();
  const ctx = store();
  await createTask(ctx, { title: 'Call the vet', due: '2026-12-06', accountId: ACC.id }, { f });
  assert.ok(f.state.tasks.some((t) => t.title === 'Call the vet'));
  const before = f.state.seen.length;
  await createTask(ctx, { title: 'Just for Hive' }, { f });
  assert.equal(f.state.seen.length, before);
});

test('deleting a task that is on Google removes it there and here', async () => {
  const f = google([{ id: 'g5', title: 'x', status: 'needsAction' }]);
  const ctx = store([{ id: 'z', title: 'x', google_id: 'g5', list_id: 'L1', synced_at: new Date(1), updated_at: new Date(1) }]);
  await deleteTask(ctx, { id: 'z' }, { f });
  assert.equal(f.state.tasks.length, 0);
  assert.equal(ctx.db.rows.length, 0);
});

test('one account failing is a problem to show, not an error', async () => {
  const f = async () => json({ error: 'invalid_grant' }, false, 400);
  const problems = await syncAll(store(), { f });
  assert.equal(problems.length, 1);
  assert.equal(problems[0].account, ACC.email);
});

test('a due date that the database returns as a Date still reads as a day', async () => {
  const ctx = { as: async () => [{ id: 't1', title: 'Pay', due: new Date('2026-12-02T00:00:00.000Z'), done: false }] };
  const [t] = await readOwner(ctx, { name: 'Eli', me: true });
  assert.equal(t.due, '2026-12-02');
});

test('a task with a due date goes to Google as a valid date even when the database gives a Date', async () => {
  const ctx = store([{ id: 'l1', title: 'Pay', due: new Date('2026-12-02T00:00:00.000Z'), updated_at: new Date(2000) }]);
  const f = google();
  await push(ctx, ACC, 'tok', { f });
  assert.equal(f.state.tasks[0].due, '2026-12-02T00:00:00.000Z');
});

test('a batch of tasks reaches Google once each, even with a second sync at the same time', async () => {
  const f = google();
  const ctx = store();
  const items = [{ title: 'Walmart', due: '2026-12-16' }, { title: 'gas', due: '2026-12-16' }, { title: 'Mow', due: '2026-12-18' }];
  const [made, other] = await Promise.all([
    createTask(ctx, { items, accountId: ACC.id }, { f, wait: async () => {} }),
    syncAccount(ctx, ACC, { f }),
  ]);
  assert.equal(made.ids.length, 3);
  assert.ok(other.skipped || other.sent >= 0);
  await syncAccount(ctx, ACC, { f });
  assert.deepEqual(f.state.tasks.map((t) => t.title).sort(), ['Mow', 'Walmart', 'gas']);
  assert.equal(ctx.db.rows.length, 3);
  assert.ok(ctx.db.rows.every((r) => r.google_id));
});

test('a second sync while one runs does nothing', async () => {
  const ctx = store();
  ctx.db.locked = true;
  assert.deepEqual(await syncAccount(ctx, ACC, { f: google() }), { skipped: true });
});
