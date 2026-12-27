import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seal } from './finances.mjs';
import { TaskError, actorFor, assigneeAccount, autoSort, readOwner, createTask, syncAccount, deleteTask, pull, push, syncAll, taskFields } from './hiveTasks.mjs';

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
    if (m?.[2]) { const t = state.tasks.find((x) => x.id === decodeURIComponent(m[2])); return t ? json(t) : json({}, false, 404); }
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
      Object.assign(find(v[7]), { title: v[0], notes: v[1], due: v[2], done: v[3], done_at: v[4], list_id: v[6], synced_at: new Date(Date.now() + 5), updated_at: new Date() });
      return Promise.resolve([]);
    }
    if (/insert into tasks.items \(title, notes, due, shared, account_id, status/.test(sql)) {
      db.rows.push({ id: `l${db.rows.length + 1}`, title: v[0], notes: v[1], due: v[2], shared: v[3], account_id: v[4], updated_at: new Date(), deleted: false });
      return Promise.resolve([{ id: `l${db.rows.length}` }]);
    }
    if (/update google.accounts set tasks_syncing_at = clock_timestamp/.test(sql)) { if (db.locked) return Promise.resolve([]); db.locked = true; return Promise.resolve([{ id: ACC.id }]); }
    if (/update google.accounts set tasks_syncing_at = null/.test(sql)) { db.locked = false; return Promise.resolve([]); }
    if (/select id from google.accounts where id/.test(sql)) return Promise.resolve([{ id: v[0] }]);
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

test('with a later() host the answer does not wait for Google', async () => {
  const f = google();
  const ctx = store();
  let work;
  await createTask(ctx, { title: 'Call the vet', accountId: ACC.id }, { f, later: (p) => { work = p; } });
  assert.ok(!f.state.tasks.some((t) => t.title === 'Call the vet'), 'not sent before the answer');
  await work;
  assert.ok(f.state.tasks.some((t) => t.title === 'Call the vet'), 'sent after');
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

/* ---------- household tasks: owner, status, projects ---------- */
import { changeMany, changeProject, changeTask, createProject, restoreTask } from './hiveTasks.mjs';

/** A database that answers by pattern and records every statement and its values. */
function scripted(answers = []) {
  const log = [];
  const tx = (strings, ...v) => {
    const sql = strings.join('?').replace(/\s+/g, ' ');
    log.push({ sql, v });
    for (const [re, rows] of answers) if (re.test(sql)) return Promise.resolve(typeof rows === 'function' ? rows(v) : rows);
    return Promise.resolve([]);
  };
  return { log, person: { uid: 'me', name: 'Eli' }, as: (fn) => fn(tx) };
}
const HID = 'h1';
const KATY = '44444444-4444-4444-4444-444444444444';
const deps = (extra = {}) => ({ hid: async () => HID, members: async () => [{ id: 'me', name: 'Eli' }, { id: KATY, name: 'Katy' }], notify: async () => ({}), ...extra });
const CUR = { id: 't1', title: 'Fix gate', notes: '', due: null, done: false, account_id: null, google_id: null, household_id: null, assignee_id: null, project_id: null, status: 'todo', shared: false };
const updates = (ctx) => ctx.log.filter((l) => /^update tasks.items set title/.test(l.sql));

test('task fields check status, project and owner', () => {
  assert.equal(taskFields({ status: 'doing' }, { partial: true }).status, 'doing');
  assert.throws(() => taskFields({ status: 'later' }, { partial: true }), /status/);
  assert.throws(() => taskFields({ project_id: 'nope' }, { partial: true }), /project/);
  assert.throws(() => taskFields({ owner: 'someone' }, { partial: true }), /who does this/);
  assert.equal(taskFields({ owner: 'household' }, { partial: true }).owner, 'household');
});

test('giving a private task to a housemate makes it a household task and nudges them', async () => {
  const ctx = scripted([[/from tasks.items where id/, [CUR]]]);
  const sent = [];
  await changeTask(ctx, { id: 't1', owner: KATY }, deps({ notify: async (to, note) => sent.push([to, note]) }));
  const [u] = updates(ctx);
  // status, project, household, assignee are the values after done: [.., done, ..]
  assert.ok(u.v.includes(HID) && u.v.includes(KATY));
  assert.deepEqual(sent[0][0], { user: KATY });
  assert.match(sent[0][1].message, /Eli gave you .Fix gate./);
});

test('giving a task to someone outside the household is refused', async () => {
  const ctx = scripted([[/from tasks.items where id/, [CUR]]]);
  await assert.rejects(changeTask(ctx, { id: 't1', owner: '11111111-1111-1111-1111-111111111111' }, deps()), /isn.t in your household/);
  assert.equal(updates(ctx).length, 0);
});

test('"household" leaves nobody on it; "me" on a private task keeps it private', async () => {
  const ctx = scripted([[/from tasks.items where id/, [CUR]]]);
  await changeTask(ctx, { id: 't1', owner: 'household', status: 'backlog' }, deps());
  const hh = updates(ctx)[0].v;
  assert.ok(hh.includes(HID) && hh.includes('backlog'));
  const ctx2 = scripted([[/from tasks.items where id/, [CUR]]]);
  await changeTask(ctx2, { id: 't1', owner: 'me' }, deps());
  assert.ok(!updates(ctx2)[0].v.includes(HID));
});

test('a private project only holds private tasks', async () => {
  const ctx = scripted([[/from tasks.items where id/, [{ ...CUR, household_id: HID, assignee_id: 'me' }]], [/from tasks.projects where id/, [{ id: 'p9', household_id: null }]]]);
  await assert.rejects(changeTask(ctx, { id: 't1', project_id: '22222222-2222-2222-2222-222222222222' }, deps()), /private project/i);
});

test('a household project makes a private task a household task owned by you', async () => {
  const ctx = scripted([[/from tasks.items where id/, [CUR]], [/from tasks.projects where id/, [{ id: 'p1', household_id: HID }]]]);
  await changeTask(ctx, { id: 't1', project_id: '33333333-3333-3333-3333-333333333333' }, deps());
  const v = updates(ctx)[0].v;
  assert.ok(v.includes(HID) && v.includes('me'));
});

test('status and done stay in step', async () => {
  const ctx = scripted([[/from tasks.items where id/, [{ ...CUR, status: 'doing' }]]]);
  await changeTask(ctx, { id: 't1', done: true }, deps());
  assert.ok(updates(ctx)[0].v.includes('done'));
  const ctx2 = scripted([[/from tasks.items where id/, [{ ...CUR, status: 'done', done: true }]]]);
  await changeTask(ctx2, { id: 't1', done: false }, deps());
  assert.ok(updates(ctx2)[0].v.includes('todo'));
});

test('a Google task given away becomes a household copy and leaves Google', async () => {
  const f = google([{ id: 'g1', title: 'Fix gate', status: 'needsAction' }]);
  const ctx = scripted([
    [/from tasks.items where id = \? and not deleted/, [{ ...CUR, account_id: ACC.id, google_id: 'g1' }]],
    [/insert into tasks.items \(title, notes, due, shared, status/, [{ id: 'copy1' }]],
    [/select id, account_id, google_id from tasks.items/, [{ id: 't1', account_id: ACC.id, google_id: 'g1' }]],
  ]);
  const out = await changeTask(ctx, { id: 't1', owner: 'household' }, deps({ f, wait: async () => {} }));
  assert.equal(out.id, 'copy1');
  assert.ok(ctx.log.some((l) => /update tasks.items set deleted = true, updated_at/.test(l.sql)), 'the original is marked deleted so sync removes it from Google');
});

test('deleting a Hive-only task sends it to the trash; restore brings it back; Google ones cannot be restored', async () => {
  const ctx = scripted([[/select id, account_id, google_id from tasks.items/, [{ id: 't1', account_id: null, google_id: null }]]]);
  await deleteTask(ctx, { id: 't1' });
  assert.ok(ctx.log.some((l) => /set deleted = true, deleted_at = now\(\)/.test(l.sql)));
  assert.ok(!ctx.log.some((l) => /delete from tasks.items/.test(l.sql)));
  const back = scripted([[/set deleted = false/, [{ id: 't1' }]]]);
  assert.deepEqual(await restoreTask(back, { id: 't1' }), { ok: true });
  await assert.rejects(restoreTask(scripted(), { id: 't1' }), /can.t be brought back/);
});

test('changing several tasks applies the same change to each', async () => {
  const ctx = scripted([[/from tasks.items where id/, [CUR]]]);
  const out = await changeMany(ctx, { ids: ['a', 'b'], status: 'doing' }, deps());
  assert.deepEqual(out, { ok: true, ids: ['a', 'b'] });
  assert.equal(updates(ctx).length, 2);
  await assert.rejects(changeMany(ctx, { ids: [] }, deps()), /Pick some tasks/);
});

test('a new household task is a backlog item when unowned, and goes on the household Google account when one is linked', async () => {
  const none = scripted([[/insert into tasks.items/, [{ id: 'n1' }]]]);
  await createTask(none, { title: 'Order hay', owner: 'household' }, deps());
  const ins = none.log.find((l) => /insert into tasks.items/.test(l.sql));
  assert.ok(ins.v.includes('backlog') && ins.v.includes(HID));
  assert.ok(!ins.v.includes('house-acct'), 'no household account linked: stays Hive-only');
  const ctx = scripted([
    [/from google.accounts where status = 'ok' and tasks_on and share_household/, [{ id: 'my-acct', email: 'eli@gmail.com' }, { id: 'house-acct', email: 'household@flyingdoublemranch.com' }]],
    [/insert into tasks.items/, [{ id: 'n2' }]],
  ]);
  await createTask(ctx, { title: 'Order hay', owner: 'household', accountId: undefined }, deps());
  const row = ctx.log.find((l) => /insert into tasks.items/.test(l.sql));
  assert.ok(row.v.includes('house-acct') && row.v.includes(HID));
});

test('projects: made for the household or just you, with checked color and icon', async () => {
  const ctx = scripted([[/insert into tasks.projects/, [{ id: 'p1' }]]]);
  assert.deepEqual(await createProject(ctx, { name: ' Garden ', color: '#2c6a43', icon: 'tree' }, { hid: async () => HID }), { id: 'p1' });
  assert.ok(ctx.log[0].v.includes(HID) && ctx.log[0].v.includes('Garden'));
  const mine = scripted([[/insert into tasks.projects/, [{ id: 'p2' }]]]);
  await createProject(mine, { name: 'Mine', shared: false }, { hid: async () => HID });
  assert.ok(!mine.log[0].v.includes(HID));
  await assert.rejects(createProject(scripted(), { name: 'x', color: 'red' }, { hid: async () => HID }), /color/);
  await assert.rejects(createProject(scripted(), { name: 'x', icon: 'rocket' }, { hid: async () => HID }), /icon/);
  await assert.rejects(createProject(scripted(), { name: 'x' }, { hid: async () => null }), /Join a household/);
  await assert.rejects(changeProject(scripted(), { id: 'p1', name: 'y' }), /gone/);
});

const PID = '55555555-5555-5555-5555-555555555555';

test('autoSort files a loose task into the project Claude picks, and leaves a task with no fit', async () => {
  const ctx = scripted([
    [/from tasks.projects where \(archived/, [{ id: PID, name: 'Farm' }]],
    [/select project_id from tasks.items/, [{ project_id: null }]],
    [/from tasks.items where id/, [CUR]],
    [/from tasks.projects where id/, [{ id: PID, household_id: HID }]],
  ]);
  const asked = [];
  const pick = async (text) => { asked.push(text); return text === 'Fix gate' ? PID : null; };
  await autoSort(ctx, [{ id: 't1', title: 'Fix gate' }, { id: 't2', title: 'Whatever' }], deps({ pick }));
  assert.deepEqual(asked, ['Fix gate', 'Whatever']);
  assert.equal(updates(ctx).length, 1);
  assert.ok(updates(ctx)[0].v.includes(PID));
});

test('autoSort never overwrites a project that is already set, and never throws', async () => {
  const ctx = scripted([
    [/from tasks.projects where \(archived/, [{ id: PID, name: 'Farm' }]],
    [/select project_id from tasks.items/, [{ project_id: 'other' }]],
  ]);
  await autoSort(ctx, [{ id: 't1', title: 'Fix gate' }], deps({ pick: async () => PID }));
  assert.equal(updates(ctx).length, 0);
  await autoSort(ctx, [{ id: 't1', title: 'x' }], deps({ pick: async () => { throw new Error('boom'); } }));
});

test('createTask with autosort answers first and sorts later', async () => {
  const ctx = store();
  let work;
  await createTask(ctx, { title: 'Fix gate', autosort: true }, deps({ later: (p) => { work = p; }, pick: async () => null }));
  assert.ok(work, 'sorting handed to later()');
  await work;
});

test('push: one task Google refuses does not hold the rest back; the next sync tries it again', async () => {
  const f0 = google([{ id: 'g1', title: 'a', status: 'needsAction', updated: '2026-01-01T00:00:00Z' }, { id: 'g2', title: 'b', status: 'needsAction', updated: '2026-01-01T00:00:00Z' }]);
  const f = async (url, init = {}) => (init.method === 'PATCH' && String(url).includes('/g1') ? json({}, false, 500) : f0(url, init));
  const ctx = store([
    { id: 'a', title: 'a', google_id: 'g1', list_id: 'L1', done: true, synced_at: new Date(500), updated_at: new Date() },
    { id: 'b', title: 'b', google_id: 'g2', list_id: 'L1', done: true, synced_at: new Date(500), updated_at: new Date() },
  ]);
  const out = await push(ctx, ACC, 'tok', { f });
  assert.deepEqual(out, { sent: 1, failed: 1 });
  assert.equal(f0.state.tasks.find((t) => t.id === 'g2').status, 'completed');
  assert.ok(ctx.db.rows.find((r) => r.id === 'a').synced_at < ctx.db.rows.find((r) => r.id === 'a').updated_at, 'the failed one stays pending');
});

test('push: a task changed in Google after Hive last changed it is not overwritten', async () => {
  const f = google([{ id: 'g1', title: 'Renamed in Google', status: 'needsAction', updated: new Date().toISOString() }]);
  const ctx = store([{ id: 'a', title: 'Old name', google_id: 'g1', list_id: 'L1', done: false, synced_at: new Date(500), updated_at: new Date(900) }]);
  await push(ctx, ACC, 'tok', { f });
  assert.ok(!f.state.seen.some((s) => s.startsWith('PATCH')), 'Google keeps its newer copy');
});

test('a housemate\'s tick reaches Google through the account owner', async () => {
  const asks = [];
  const mk = (uid, owns) => ({ person: { uid }, as: (fn) => fn((strings, ...v) => { asks.push(`${uid}:${strings.join('?').replace(/\s+/g, ' ').slice(0, 40)}`); return Promise.resolve(owns ? [{ id: v[0] }] : []); }) });
  const nate = mk('nate', false), eli = mk('eli', true);
  const members = async () => [{ id: 'nate', name: 'Nate' }, { id: 'eli', name: 'Eli', email: 'eli@x.com' }];
  const actor = await actorFor(nate, 'ranch-acct', { members, contextOf: (p) => (p.uid === 'eli' ? eli : nate) });
  assert.equal(actor, eli);
  assert.equal(await actorFor(nate, 'ranch-acct', { members, contextOf: () => nate }), null, 'nobody owns it: no actor');
});

test('an assigned task goes on the assignee\'s own account, never a shared ranch address; none linked is said', async () => {
  const mkCtx = (uid, rows) => ({ person: { uid }, as: (fn) => fn(() => Promise.resolve(rows)) });
  const accts = [{ id: 'r1', email: 'ranch@flyingdoublemranch.com' }, { id: 'e1', email: 'eli@gmail.com' }, { id: 'e2', email: 'eli.second@gmail.com' }];
  const members = async () => [{ id: 'eli', name: 'Eli', email: 'eli@gmail.com' }, { id: 'nate', name: 'Nate', email: 'nate@gmail.com' }];
  const contexts = { eli: mkCtx('eli', accts), nate: mkCtx('nate', []) };
  const me = mkCtx('nate', []);
  const got = await assigneeAccount(me, 'eli', { members, contextOf: (p) => contexts[p.uid] });
  assert.equal(got.account.id, 'e1', 'their sign-in address wins over ranch@');
  const none = await assigneeAccount(mkCtx('eli', accts), 'nate', { members, contextOf: (p) => contexts[p.uid] });
  assert.equal(none.account, null);
  assert.equal(none.name, 'Nate');
});
