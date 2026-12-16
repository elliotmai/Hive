/*
 * Hive's own Tasks (netlify/functions/tasks.mjs, src/hive/Tasks.jsx).
 *
 * A task is a row in tasks.items. When it belongs to one of this person's
 * linked Google accounts (netlify/lib/googleAccounts.mjs, tasks switched on)
 * it is kept in step with Google Tasks both ways: a sync first sends what
 * changed in Hive, then takes what changed in Google. Hive wins a tie. A task
 * with no account stays in Hive.
 *
 * Another household member's tasks are read as them (their own row security),
 * and only the ones on an account they share, or Hive-only ones they marked
 * shared. They are for looking, not changing.
 *
 * Outside calls take `f` (fetch) for the tests.
 */
import { tokenFor } from './googleAccounts.mjs';

const API = 'https://www.googleapis.com/tasks/v1';
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const KEEP_DONE_DAYS = 14;

export class TaskError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function g(f, token, method, url, body) {
  const res = await f(`${API}${url}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(12000),
  });
  if (method === 'DELETE' && (res.ok || res.status === 404 || res.status === 410)) return {};
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new TaskError(res.status === 401 ? 409 : 502, `Google answered ${res.status}`), { google: res.status });
  return out;
}

/* ------------------------------------------------------------ input -- */

const clip = (v, n) => String(v ?? '').replace(/\s+$/, '').slice(0, n);

/** The fields of a task from what the page sent; `partial` keeps only those given. Throws a 400 saying what's wrong. */
export function taskFields(input, { partial = false } = {}) {
  const out = {};
  if (!partial || 'title' in input) {
    const title = clip(input.title, 500).trim();
    if (!title) throw new TaskError(400, 'Give the task a name.');
    out.title = title;
  }
  if ('notes' in input) out.notes = clip(input.notes, 8000);
  if ('due' in input) {
    if (input.due && !DAY_RE.test(input.due)) throw new TaskError(400, 'Pick the due date again.');
    out.due = input.due || null;
  }
  if ('done' in input) out.done = Boolean(input.done);
  if ('shared' in input) out.shared = Boolean(input.shared);
  return out;
}

const toGoogle = (t) => ({
  title: t.title,
  notes: t.notes || '',
  due: t.due ? `${dayOf(t.due)}T00:00:00.000Z` : null,
  status: t.done ? 'completed' : 'needsAction',
  ...(t.done ? {} : { completed: null }),
});

// A date column comes back from the database as a Date (midnight UTC); Google sends an ISO string.
const dayOf = (v) => (!v ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const iso = (d) => new Date(d).toISOString();

/* ---------------------------------------------------------- reading -- */

/** One person's tasks. `only` keeps what the household may see. */
export async function readOwner(ctx, owner, { only = false } = {}) {
  const rows = await ctx.as((tx) => (only
    ? tx`select i.id, i.title, i.notes, i.due, i.done, i.done_at, i.shared, i.account_id, i.google_id, i.updated_at,
           a.email as account, a.color as color, false as pending
         from tasks.items i left join google.accounts a on a.id = i.account_id
         where not i.deleted and (i.done = false or i.done_at > now() - interval '14 days')
           and ((i.account_id is not null and a.share_household) or (i.account_id is null and i.shared))
         order by i.done, i.due nulls last, i.created_at limit 1000`
    : tx`select i.id, i.title, i.notes, i.due, i.done, i.done_at, i.shared, i.account_id, i.google_id, i.updated_at,
           a.email as account, a.color as color, (i.synced_at is null or i.updated_at > i.synced_at) as pending
         from tasks.items i left join google.accounts a on a.id = i.account_id
         where not i.deleted and (i.done = false or i.done_at > now() - interval '14 days')
         order by i.done, i.due nulls last, i.created_at limit 1000`));
  return rows.map((r) => ({ ...r, due: dayOf(r.due), owner: owner.name || '', mine: Boolean(owner.me) }));
}

/** This person's accounts with Tasks switched on: where a new task can live. */
export async function taskAccounts(ctx) {
  return ctx.as((tx) => tx`select id, email, color, status from google.accounts where tasks_on order by created_at`);
}

/** Your tasks, plus the household's shared ones when `household` is set. */
export async function load(ctx, { household = false } = {}, { members, contextOf } = {}) {
  const me = { name: ctx.person.name || '', me: true };
  const jobs = [readOwner(ctx, me), taskAccounts(ctx)];
  if (household && members && contextOf) {
    for (const m of await members(ctx.person.uid)) {
      if (m.id === ctx.person.uid) continue;
      const mctx = contextOf({ uid: m.id, email: m.email, email_verified: true, name: m.name });
      jobs.push(readOwner(mctx, { name: m.name, me: false }, { only: true }).catch(() => []));
    }
  }
  const [mine, accounts, ...others] = await Promise.all(jobs);
  return { tasks: [...mine, ...others.flat()], accounts };
}

/* ---------------------------------------------------------- writing -- */

async function ownAccount(ctx, accountId) {
  if (!accountId) return null;
  const [a] = await ctx.as((tx) => tx`select id, email from google.accounts where id = ${accountId} and tasks_on`);
  if (!a) throw new TaskError(400, 'Pick one of your own linked accounts, with Tasks switched on.');
  return a;
}

/**
 * Add a task. `accountId` puts it on that Google account; leave it out for a
 * Hive-only task. `items: [{ title, due, ... }]` adds several at once with one
 * sync at the end (so they reach Google once each).
 */
export async function createTask(ctx, input, deps = {}) {
  const many = Array.isArray(input.items);
  const list = many ? input.items.slice(0, 50).map((x) => taskFields({ ...x, shared: x.shared ?? input.shared })) : [taskFields(input)];
  if (!list.length) throw new TaskError(400, 'Give the task a name.');
  const account = await ownAccount(ctx, input.accountId);
  const ids = [];
  for (const t of list) {
    const [row] = await ctx.as((tx) => tx`insert into tasks.items (title, notes, due, shared, account_id)
      values (${t.title}, ${t.notes || ''}, ${t.due ?? null}, ${t.shared ?? false}, ${account?.id ?? null}) returning id`);
    ids.push(row.id);
  }
  if (account) await trySync(ctx, account.id, deps);
  return many ? { ids } : { id: ids[0] };
}

/** Change a task. Only the fields given change. */
export async function changeTask(ctx, input, deps = {}) {
  const id = input.id;
  if (!id) throw new TaskError(400, 'Which task?');
  const t = taskFields(input, { partial: true });
  const [cur] = await ctx.as((tx) => tx`select id, account_id from tasks.items where id = ${id} and not deleted`);
  if (!cur) throw new TaskError(404, 'That task is gone.');
  const merged = { ...t };
  await ctx.as((tx) => tx`update tasks.items set
      title = coalesce(${merged.title ?? null}, title),
      notes = coalesce(${merged.notes ?? null}, notes),
      due = case when ${'due' in merged} then ${merged.due ?? null}::date else due end,
      done = coalesce(${merged.done ?? null}, done),
      done_at = case when ${'done' in merged} then (case when ${merged.done ?? false} then now() else null end) else done_at end,
      shared = coalesce(${merged.shared ?? null}, shared),
      updated_at = now()
    where id = ${id}`);
  if (cur.account_id) await trySync(ctx, cur.account_id, deps);
  return { ok: true };
}

/** Delete a task. On a Google account it is removed from Google on the next sync (now, if Google answers). */
export async function deleteTask(ctx, input, deps = {}) {
  const id = input.id;
  if (!id) throw new TaskError(400, 'Which task?');
  const [cur] = await ctx.as((tx) => tx`select id, account_id, google_id from tasks.items where id = ${id}`);
  if (!cur) return { ok: true };
  if (cur.google_id && cur.account_id) {
    await ctx.as((tx) => tx`update tasks.items set deleted = true, updated_at = now() where id = ${id}`);
    await trySync(ctx, cur.account_id, deps);
  } else {
    await ctx.as((tx) => tx`delete from tasks.items where id = ${id}`);
  }
  return { ok: true };
}

/* ------------------------------------------------------------- sync -- */

/** Send what changed in Hive to Google. */
export async function push(ctx, account, token, { f = fetch } = {}) {
  const rows = await ctx.as((tx) => tx`select id, title, notes, due, done, list_id, google_id, deleted from tasks.items
    where account_id = ${account.id} and (google_id is null or synced_at is null or updated_at > synced_at) limit 200`);
  let sent = 0;
  for (const r of rows) {
    if (r.deleted) {
      if (r.google_id) await g(f, token, 'DELETE', `/lists/${encodeURIComponent(r.list_id || '@default')}/tasks/${encodeURIComponent(r.google_id)}`);
      await ctx.as((tx) => tx`delete from tasks.items where id = ${r.id}`);
    } else if (!r.google_id) {
      const made = await g(f, token, 'POST', '/lists/@default/tasks', toGoogle(r));
      const listId = '@default';
      await ctx.as((tx) => tx`update tasks.items set google_id = ${made.id}, list_id = ${listId}, synced_at = clock_timestamp() where id = ${r.id}`);
    } else {
      await g(f, token, 'PATCH', `/lists/${encodeURIComponent(r.list_id || '@default')}/tasks/${encodeURIComponent(r.google_id)}`, toGoogle(r));
      await ctx.as((tx) => tx`update tasks.items set synced_at = clock_timestamp() where id = ${r.id}`);
    }
    sent++;
  }
  return sent;
}

/** Take what changed in Google into Hive. A task with a change waiting to go out is left alone. */
export async function pull(ctx, account, token, { f = fetch } = {}) {
  const lists = (await g(f, token, 'GET', '/users/@me/lists?maxResults=100')).items || [];
  const cutoff = Date.now() - KEEP_DONE_DAYS * 864e5;
  let took = 0;
  // One read of what Hive has, instead of one per Google task.
  const have = new Map((await ctx.as((tx) => tx`select id, google_id, title, updated_at, synced_at from tasks.items where account_id = ${account.id} and google_id is not null`)).map((r) => [r.google_id, r]));
  for (const list of lists) {
    let page = '';
    for (let i = 0; i < 5; i++) {
      const q = new URLSearchParams({ showCompleted: 'true', showHidden: 'true', maxResults: '100' });
      if (page) q.set('pageToken', page);
      const body = await g(f, token, 'GET', `/lists/${encodeURIComponent(list.id)}/tasks?${q}`);
      for (const t of body.items || []) {
        const local = have.get(t.id);
        const done = t.status === 'completed';
        const doneAt = done ? iso(t.completed || t.updated) : null;
        if (!local) {
          if (t.deleted || !String(t.title || '').trim()) continue;
          if (done && new Date(doneAt).getTime() < cutoff) continue;
          await ctx.as((tx) => tx`insert into tasks.items (title, notes, due, done, done_at, account_id, list_id, google_id, synced_at)
            values (${clip(t.title, 500)}, ${clip(t.notes, 8000)}, ${dayOf(t.due)}, ${done}, ${doneAt}, ${account.id}, ${list.id}, ${t.id}, clock_timestamp())
            on conflict do nothing`);
          took++;
        } else if (!local.synced_at || new Date(local.updated_at) > new Date(local.synced_at)) {
          continue; // Hive has a newer change on its way; Hive wins.
        } else if (t.deleted) {
          await ctx.as((tx) => tx`delete from tasks.items where id = ${local.id}`);
          took++;
        } else if (new Date(t.updated) > new Date(local.synced_at)) {
          await ctx.as((tx) => tx`update tasks.items set title = ${clip(t.title, 500) || local.title}, notes = ${clip(t.notes, 8000)}, due = ${dayOf(t.due)},
              done = ${done}, done_at = ${doneAt}, list_id = ${list.id}, updated_at = now(), synced_at = clock_timestamp() + interval '1 millisecond'
            where id = ${local.id}`);
          took++;
        }
      }
      if (!body.nextPageToken) break;
      page = body.nextPageToken;
    }
  }
  return took;
}

/**
 * Sync one account: Hive's changes out, then Google's in. Only one sync runs
 * per account at a time (google.accounts.tasks_syncing_at): two at once sent
 * the same new task to Google twice. Returns { skipped: true } when another is
 * already running.
 */
export async function syncAccount(ctx, account, { f = fetch, den } = {}) {
  const [got] = await ctx.as((tx) => tx`update google.accounts set tasks_syncing_at = clock_timestamp()
    where id = ${account.id} and (tasks_syncing_at is null or tasks_syncing_at < clock_timestamp() - interval '60 seconds') returning id`);
  if (!got) return { skipped: true };
  try {
    const token = await tokenFor(ctx, account.id, { f, den });
    const sent = await push(ctx, account, token, { f });
    const took = await pull(ctx, account, token, { f });
    return { sent, took };
  } finally {
    await ctx.as((tx) => tx`update google.accounts set tasks_syncing_at = null where id = ${account.id}`).catch(() => {});
  }
}

/** Right after a change: best effort. If another sync is running, try again shortly; a failure leaves the change waiting for the next sync. */
async function trySync(ctx, accountId, { f = fetch, den, wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  try {
    for (let i = 0; i < 3; i++) {
      const r = await syncAccount(ctx, { id: accountId }, { f, den });
      if (!r.skipped) return;
      await wait(1500);
    }
  } catch (e) { console.error('[tasks sync]', e.message); }
}

/** Sync every working account with Tasks on. Returns problems to show, never throws for one account. */
const withTimeout = (f, ms) => (url, init = {}) => f(url, { ...init, signal: init.signal || AbortSignal.timeout(ms) });

export async function syncAll(ctx, { f = fetch, den } = {}) {
  f = withTimeout(f, 8000);
  const accounts = await ctx.as((tx) => tx`select id, email from google.accounts where status = 'ok' and tasks_on order by created_at`);
  const problems = [];
  await Promise.all(accounts.map(async (a) => {
    try {
      await Promise.race([syncAccount(ctx, a, { f, den }), new Promise((_, no) => setTimeout(() => no(new Error('timed out')), 15000))]);
    } catch (e) {
      console.warn('[tasks sync]', a.email, e.status || '', e.google || '', e.message);
      problems.push({ account: a.email, error: e.status === 409 ? 'Link this account again in Settings.' : 'Google didn’t answer.' });
    }
  }));
  return problems;
}
