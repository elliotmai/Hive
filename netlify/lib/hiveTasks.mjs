/*
 * Hive's own Tasks (netlify/functions/tasks.mjs, src/hive/Tasks.jsx).
 *
 * A task is a row in tasks.items. When it belongs to one of this person's
 * linked Google accounts (netlify/lib/googleAccounts.mjs, tasks switched on)
 * it is kept in step with Google Tasks both ways: a sync first sends what
 * changed in Hive, then takes what changed in Google. Hive wins a tie. A task
 * with no account stays in Hive.
 *
 * Another household member's private tasks are read as them (their own row
 * security), and only the ones on an account they share, or Hive-only ones they
 * marked shared. They are for looking, not changing.
 *
 * Household tasks (household_id set, supabase/migrations/20261222040000) belong
 * to the whole household: every member can see and change them. They have a
 * status (backlog, to do, doing, done), an optional project, and an assignee
 * (a person, or nobody = the household backlog). They are kept on the household Google account (household@ or ranch@, linked with Tasks and "household" on) when there is one.
 *
 * Outside calls take `f` (fetch) for the tests.
 */
import { denFor } from './finances.mjs';
import { tokenFor } from './googleAccounts.mjs';
import { householdOf } from './household.mjs';

const API = 'https://www.googleapis.com/tasks/v1';
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const KEEP_DONE_DAYS = 14;
const TRASH_DAYS = 30;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
export const STATUSES = ['backlog', 'todo', 'doing', 'done'];
export const PROJECT_ICONS = ['folder', 'house', 'barn', 'cooking-pot', 'airplane-tilt', 'shopping-cart', 'wrench', 'tree', 'heart', 'briefcase', 'cow', 'book-open'];
// Projects every household starts with (made the first time someone opens the board).
const STARTER_PROJECTS = [['Home', '#2a5890', 'house'], ['Farm', '#2c6a43', 'barn'], ['Kitchen', '#8e3553', 'cooking-pot'], ['Errands', '#4a5058', 'shopping-cart'], ['Trips', '#0e5c55', 'airplane-tilt']];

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
  if ('remind_at' in input) out.remind_at = remindAt(input.remind_at);
  if ('shared' in input) out.shared = Boolean(input.shared);
  if ('status' in input) {
    if (!STATUSES.includes(input.status)) throw new TaskError(400, 'Pick a status: backlog, to do, doing or done.');
    out.status = input.status;
  }
  if ('project_id' in input) {
    if (input.project_id && !UUID_RE.test(input.project_id)) throw new TaskError(400, 'Pick the project again.');
    out.project_id = input.project_id || null;
  }
  // Who does it: 'me', 'household' (nobody yet), or a housemate's id.
  if (input.owner !== undefined && input.owner !== null) {
    if (!['me', 'household'].includes(input.owner) && !UUID_RE.test(String(input.owner))) throw new TaskError(400, 'Pick who does this again.');
    out.owner = input.owner;
  }
  return out;
}

/** A reminder time from the page: an ISO moment, or empty to clear it. */
export function remindAt(v) {
  if (v === null || v === '' || v === undefined) return null;
  const ms = Date.parse(v);
  if (!Number.isFinite(ms)) throw new TaskError(400, 'Pick the reminder time again.');
  return new Date(ms).toISOString();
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

/** One person's private tasks. `only` keeps what the household may see. */
export async function readOwner(ctx, owner, { only = false } = {}) {
  const rows = await ctx.as((tx) => (only
    ? tx`select i.id, i.title, i.notes, i.due, i.done, i.done_at, i.shared, i.status, i.project_id, i.assignee_id, i.household_id, i.account_id, i.google_id, i.updated_at, i.remind_at,
           a.email as account, a.color as color, false as pending
         from tasks.items i left join google.accounts a on a.id = i.account_id
         where not i.deleted and i.household_id is null and (i.done = false or i.done_at > now() - interval '14 days')
           and ((i.account_id is not null and a.share_household) or (i.account_id is null and i.shared))
         order by i.done, i.due nulls last, i.created_at limit 1000`
    : tx`select i.id, i.title, i.notes, i.due, i.done, i.done_at, i.shared, i.status, i.project_id, i.assignee_id, i.household_id, i.account_id, i.google_id, i.updated_at, i.remind_at,
           a.email as account, a.color as color, (i.synced_at is null or i.updated_at > i.synced_at) as pending
         from tasks.items i left join google.accounts a on a.id = i.account_id
         where not i.deleted and i.household_id is null and (i.done = false or i.done_at > now() - interval '14 days')
         order by i.done, i.due nulls last, i.created_at limit 1000`));
  return rows.map((r) => ({ ...r, due: dayOf(r.due), owner: owner.name || '', mine: Boolean(owner.me), pool: false }));
}

/** The household's tasks (everyone can change them). `people` maps a member id to a name. */
export async function readPool(ctx, people = new Map()) {
  const me = ctx.person.uid;
  const rows = await ctx.as((tx) => tx`select i.id, i.title, i.notes, i.due, i.done, i.done_at, i.shared, i.status, i.project_id, i.assignee_id, i.household_id, i.account_id, i.google_id, i.updated_at, i.remind_at, i.user_id
    from tasks.items i
    where not i.deleted and i.household_id is not null and (i.done = false or i.done_at > now() - interval '14 days')
    order by i.done, i.due nulls last, i.created_at limit 1000`);
  return rows.map((r) => ({
    ...r, due: dayOf(r.due), pool: true, account: null, color: null, pending: false,
    mine: r.assignee_id === me,
    owner: r.assignee_id ? (people.get(r.assignee_id) || 'Someone') : 'Household',
  }));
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

/**
 * What a household screen shows besides the household's own tasks: every
 * person of its household, each with their own tasks (private ones too). Only
 * the tasks: nothing that points at a Google account (which one, its color,
 * Google's ids) leaves the server.
 */
export async function loadForScreen(ctx, { members, contextOf } = {}) {
  if (!members || !contextOf) return { tasks: [], accounts: [] };
  const people = await members(ctx.person.uid).catch(() => []);
  const lists = await Promise.all(people.map((m) => readOwner(contextOf({ uid: m.id, email: m.email, email_verified: true, name: m.name }), { name: m.name, me: false }).catch(() => [])));
  const tasks = lists.flat().map(({ account, account_id, google_id, color, pending, ...t }) => ({ ...t, account: null, account_id: null, color: null, pending: false }));
  return { tasks, accounts: [] };
}

/** Projects this person can use: the household's and their own private ones. */
export async function listProjects(ctx, { archived = false } = {}) {
  return ctx.as((tx) => tx`select id, name, color, icon, household_id, archived, sort, user_id, remind_at
    from tasks.projects where (archived = false or ${archived}) order by archived, sort, created_at`);
}

/** Make the starter projects the first time a household opens the board (two at once make them once). */
async function seedProjects(ctx, hid) {
  for (const [i, [name, color, icon]] of STARTER_PROJECTS.entries()) {
    await ctx.as((tx) => tx`insert into tasks.projects (household_id, name, color, icon, sort) values (${hid}, ${name}, ${color}, ${icon}, ${i}) on conflict do nothing`);
  }
}

/** Deleted tasks that can still be brought back (private Hive-only and household ones). */
export async function listTrash(ctx) {
  return ctx.as((tx) => tx`select id, title, project_id, household_id, deleted_at from tasks.items
    where deleted and account_id is null and deleted_at > now() - ${`${TRASH_DAYS} days`}::interval order by deleted_at desc limit 50`);
}

/**
 * Everything the Tasks tool shows: your tasks (private ones, and household ones
 * given to you), the household's pool, projects and housemates. `deps.hid`
 * finds a household (default householdOf).
 */
export async function loadBoard(ctx, opts = {}, deps = {}) {
  const { members, contextOf, hid = householdOf } = deps;
  const uid = ctx.person.uid;
  // Every read starts at once; each database call costs a round trip, so doing them one after another made a reload take seconds.
  // A household screen is nobody's: it sees the household's tasks and each housemate's own, never their Google accounts.
  const [base, householdId, listed] = await Promise.all([opts.screen ? loadForScreen(ctx, { members, contextOf }) : load(ctx, opts, { members, contextOf }), Promise.resolve(hid(uid)).catch(() => null), listProjects(ctx)]);
  let projects = listed;
  let people = [];
  let pool = [];
  if (householdId) {
    const peopleP = members ? members(uid).catch(() => []) : Promise.resolve([]);
    // A task deleted for more than a month is gone for good (Google ones leave through sync).
    const sweep = ctx.as((tx) => tx`delete from tasks.items where deleted and account_id is null and deleted_at < now() - ${`${TRASH_DAYS} days`}::interval`).catch(() => {});
    people = await peopleP;
    const names = new Map(people.map((m) => [m.id, m.name]));
    const poolP = readPool(ctx, names);
    if (!projects.some((p) => p.household_id)) { await seedProjects(ctx, householdId); projects = await listProjects(ctx); }
    [pool] = await Promise.all([poolP, sweep]);
  }
  return {
    ...base,
    tasks: [...base.tasks, ...pool],
    projects,
    members: people.map((m) => ({ id: m.id, name: m.name })),
    me: { id: uid, name: ctx.person.name || '', householdId: householdId || null, ...(opts.screen ? { screen: true } : {}) },
  };
}

/** What happened to one task, newest first. */
export async function readEvents(ctx, id) {
  if (!UUID_RE.test(String(id))) throw new TaskError(400, 'Which task?');
  return ctx.as((tx) => tx`select user_id as who, kind, detail, at from tasks.events where task_id = ${id} order by at desc limit 8`);
}

/* ---------------------------------------------------------- writing -- */

async function ownAccount(ctx, accountId) {
  if (!accountId) return null;
  const [a] = await ctx.as((tx) => tx`select id, email from google.accounts where id = ${accountId} and tasks_on`);
  if (!a) throw new TaskError(400, 'Pick one of your own linked accounts, with Tasks switched on.');
  return a;
}

/**
 * The Google account household tasks are kept on (household@ / ranch@ in
 * Eli's house): one of your own linked accounts with Tasks on and "household"
 * shared. Prefers a household@ or ranch@ address; otherwise the only shared
 * one. None (or no way to tell) means household tasks stay Hive-only.
 */
export async function householdAccount(ctx) {
  const rows = await ctx.as((tx) => tx`select id, email from google.accounts where status = 'ok' and tasks_on and share_household order by created_at`).catch(() => []);
  return rows.find((a) => /^(household|ranch)@/i.test(a.email)) || (rows.length === 1 ? rows[0] : null);
}

/** Shared accounts that are nobody's own (ranch@ and its aliases): a person's tasks never go on these. */
const SHARED_ADDRESS = /^(household|ranch|galaxyfarm|chickens|orders)@/i;

/**
 * The Google account an assigned task should live on: the assignee's own (their
 * sign-in address when it is linked, else their first linked account that isn't a
 * shared ranch address), as them. Returns { account, name }; `account` is null when
 * they have no account linked with Tasks on. Reading someone's own account list
 * writes nothing: "share with household" only decides what the household can see of
 * their personal tasks, and a household task is the household's anyway.
 */
export async function assigneeAccount(ctx, assigneeId, { members, contextOf, cache } = {}) {
  if (cache?.has(assigneeId)) return cache.get(assigneeId);
  const people = members ? await members(ctx.person.uid).catch(() => []) : [];
  const m = people.find((x) => x.id === assigneeId) || { id: assigneeId, email: '', name: 'They' };
  const actor = assigneeId === ctx.person.uid ? ctx : (contextOf ? contextOf({ uid: m.id, email: m.email, email_verified: true, name: m.name }) : null);
  let account = null;
  if (actor) {
    const rows = await actor.as((tx) => tx`select id, email from google.accounts where status = 'ok' and tasks_on order by created_at`).catch(() => []);
    account = rows.find((a) => m.email && a.email.toLowerCase() === m.email.toLowerCase()) || rows.find((a) => !SHARED_ADDRESS.test(a.email)) || null;
  }
  const out = { account, name: m.name || 'They' };
  cache?.set(assigneeId, out);
  return out;
}

/**
 * Someone who can use this Google account: the asker when it is theirs, else the
 * household member who owns it (a tick by a housemate or a household screen still
 * has to reach Google). Account rows are private to their owner, so this asks each
 * person as themselves. Returns a context, or null when nobody here owns it.
 */
export async function actorFor(ctx, accountId, { members, contextOf } = {}) {
  const sees = (c) => c.as((tx) => tx`select id from google.accounts where id = ${accountId}`).then((rows) => rows.length > 0).catch(() => false);
  if (await sees(ctx)) return ctx;
  if (!members || !contextOf) return null;
  for (const m of await members(ctx.person.uid).catch(() => [])) {
    if (m.id === ctx.person.uid) continue;
    const c = contextOf({ uid: m.id, email: m.email, email_verified: true, name: m.name });
    if (await sees(c)) return c;
  }
  return null;
}

/**
 * Where a task ends up after a change: its status, project, household and
 * assignee, worked out from what it is now (`cur`) and what was asked (`f`).
 * Giving it to a housemate, or to the household, makes it a household task;
 * a household project does too. Private projects only hold private tasks.
 */
async function place(ctx, cur, f, { hid = householdOf, members, projectCache } = {}) {
  // One lookup per project per request (adding five tasks to one project asked five times).
  const projectOf = async (id) => {
    if (projectCache?.has(id)) return projectCache.get(id);
    const [row] = await ctx.as((tx) => tx`select id, household_id from tasks.projects where id = ${id}`);
    projectCache?.set(id, row);
    return row;
  };
  const me = ctx.person.uid;
  let { household_id = null, assignee_id = null, project_id = null, status = 'todo' } = cur;
  if ('status' in f) status = f.status;
  else if ('done' in f) status = f.done ? 'done' : (cur.status === 'done' ? 'todo' : cur.status || 'todo');
  let project = null;
  if ('project_id' in f) {
    project_id = f.project_id;
    if (project_id) {
      project = await projectOf(project_id);
      if (!project) throw new TaskError(400, 'That project is gone. Pick another.');
    }
  } else if (project_id) {
    project = await projectOf(project_id);
  }
  const owner = f.owner;
  if (project?.household_id && 'project_id' in f && !household_id) { household_id = project.household_id; assignee_id = me; }
  if (owner === 'me') {
    if (household_id) assignee_id = me;
  } else if (owner) {
    const home = household_id || await Promise.resolve(hid(me)).catch(() => null);
    if (!home) throw new TaskError(400, 'Join a household in Settings to share tasks.');
    household_id = home;
    if (owner === 'household') assignee_id = null;
    else {
      const people = members ? await members(me).catch(() => []) : [];
      if (!people.some((m) => m.id === owner)) throw new TaskError(400, 'That person isn’t in your household.');
      assignee_id = owner;
    }
  }
  if (household_id && project && !project.household_id) throw new TaskError(400, 'A private project only holds your own tasks. Pick a household project, or keep it with you.');
  return { status, done: status === 'done', project_id, household_id, assignee_id };
}

async function logEvent(ctx, taskId, kind, detail = '') {
  await ctx.as((tx) => tx`insert into tasks.events (task_id, kind, detail) values (${taskId}, ${kind}, ${String(detail).slice(0, 200)})`).catch(() => {});
}

/**
 * Add a task. `accountId` puts it on that Google account; leave it out for a
 * Hive-only task. `items: [{ title, due, ... }]` adds several at once with one
 * sync at the end (so they reach Google once each). `status`, `project_id` and
 * `owner` ('me' | 'household' | a housemate's id) work as when changing one.
 */
export async function createTask(ctx, input, deps = {}) {
  const many = Array.isArray(input.items);
  const list = many ? input.items.slice(0, 50).map((x) => taskFields({ ...x, shared: x.shared ?? input.shared })) : [taskFields(input)];
  if (!list.length) throw new TaskError(400, 'Give the task a name.');
  const account = await ownAccount(ctx, input.accountId);
  const ids = [];
  let houseAcct; // looked up once, only if a household task needs it
  const projectCache = new Map();
  const assignees = new Map();
  // Work out where each lands first, then save them all in one go: every separate database call costs a round trip.
  const placed = [];
  for (const t of list) {
    // A new task starts as "to do", or "backlog" when it is going to the shared pile unowned.
    const want = { ...t };
    if (!('status' in want) && want.owner === 'household') want.status = 'backlog';
    const at = await place(ctx, {}, want, { ...deps, projectCache });
    // Household tasks live on the household Google account (when one is linked), whatever account was picked.
    if (at.household_id && houseAcct === undefined) houseAcct = await householdAccount(ctx);
    at.account = at.household_id ? (houseAcct || null) : account;
    // Given to a person: it goes on their Google account; with none linked it stays on the household one.
    if (at.household_id && at.assignee_id) {
      const r = await assigneeAccount(ctx, at.assignee_id, { ...deps, cache: assignees });
      if (r.account) at.account = r.account; else at.missing = r.name;
    }
    placed.push([t, at]);
  }
  const rows = await ctx.as(async (tx) => {
    const made = [];
    for (const [t, at] of placed) {
      const [row] = await tx`insert into tasks.items (title, notes, due, shared, account_id, status, done, done_at, project_id, household_id, assignee_id, remind_at)
        values (${t.title}, ${t.notes || ''}, ${t.due ?? null}, ${t.shared ?? false}, ${at.account?.id ?? null}, ${at.status}, ${at.done}, ${at.done ? new Date().toISOString() : null}, ${at.project_id}, ${at.household_id}, ${at.assignee_id}, ${t.remind_at ?? null}) returning id`;
      made.push(row.id);
    }
    return made;
  });
  ids.push(...rows);
  for (const [i, [t, at]] of placed.entries()) {
    if (at.household_id && at.assignee_id && at.assignee_id !== ctx.person.uid) await nudge(ctx, at.assignee_id, t.title, deps);
    if (at.missing) await logEvent(ctx, ids[i], 'google', `${at.missing} has no Google account linked, so this stays on the household one.`);
  }
  // Tasks saved before Claude's reading reached the page get their project afterwards, off the save path.
  if (input.autosort) {
    const loose = placed.map(([t, at], i) => ({ id: ids[i], title: t.title, at })).filter((x) => !x.at.project_id);
    if (loose.length) await afterSave(deps, autoSort(ctx, loose, deps));
  }
  for (const id of new Set(placed.map(([, at]) => at.account?.id).filter(Boolean))) await afterSave(deps, trySync(ctx, id, deps));
  return many ? { ids } : { id: ids[0] };
}

/**
 * File tasks that have no project into the one they belong to (Claude's pick,
 * never a guess: no clear fit leaves the task alone). Best effort; a failure
 * just leaves the task where it is. Only fills a project that is still empty.
 */
export async function autoSort(ctx, loose, { pick, ...deps } = {}) {
  try {
    const projects = (await listProjects(ctx)).map((p) => ({ id: p.id, name: p.name }));
    if (!projects.length) return;
    const choose = pick || (await import('./smartAdd.mjs')).pickOption;
    await Promise.all(loose.map(async (x) => {
      try {
        const id = await choose(x.title, projects, { what: 'project' });
        if (!id) return;
        const [cur] = await ctx.as((tx) => tx`select project_id from tasks.items where id = ${x.id} and not deleted`);
        if (cur && !cur.project_id) await changeTask(ctx, { id: x.id, project_id: id }, deps);
      } catch (e) { console.warn('[tasks autosort]', e.message); }
    }));
  } catch (e) { console.warn('[tasks autosort]', e.message); }
}

/** Tell a housemate a task is theirs now. Best effort: a failed nudge never fails the change. */
async function nudge(ctx, to, title, { notify } = {}) {
  try {
    const send = notify || (await import('./notify.mjs')).notify;
    await send({ user: to }, { title: 'Tasks', message: `${ctx.person.name || 'Someone'} gave you “${title}”`, app: 'tasks' });
  } catch (e) { console.warn('[tasks nudge]', e.message); }
}

/** Change a task. Only the fields given change. Returns { ok, id? }: `id` is a new id when a Google task became a household one. */
export async function changeTask(ctx, input, deps = {}) {
  const id = input.id;
  if (!id) throw new TaskError(400, 'Which task?');
  const t = taskFields(input, { partial: true });
  const [cur] = await ctx.as((tx) => tx`select id, title, notes, due, done, account_id, google_id, list_id, household_id, assignee_id, project_id, status, shared, remind_at
    from tasks.items where id = ${id} and not deleted`);
  if (!cur) throw new TaskError(404, 'That task is gone.');
  const at = await place(ctx, cur, t, deps);
  const going = at.household_id && !cur.household_id;
  // A household task is kept on the household Google account; a private one on a personal account stays where it is.
  const house = at.household_id ? await householdAccount(ctx) : null;
  // Given to a person (or taken back to the household): the task moves to their Google account, or back to the household one.
  let target = house, missing = null;
  const reassigned = Boolean(at.household_id) && (going || at.assignee_id !== cur.assignee_id);
  if (reassigned && at.assignee_id) {
    const r = await assigneeAccount(ctx, at.assignee_id, deps);
    if (r.account) target = r.account; else { target = null; missing = r.name; }
  }
  const acctId = !at.household_id ? cur.account_id : going ? (target?.id ?? house?.id ?? null) : reassigned ? (target?.id ?? cur.account_id ?? house?.id ?? null) : (cur.account_id ?? house?.id ?? null);
  const moved = Boolean(cur.account_id) && !going && acctId !== cur.account_id;
  if (going && cur.account_id && cur.account_id !== acctId) {
    // A task on a personal Google account can't be shared: make a household copy (on the household account) and take the original off Google.
    const [copy] = await ctx.as((tx) => tx`insert into tasks.items (title, notes, due, shared, status, done, done_at, project_id, household_id, assignee_id, remind_at, account_id)
      values (${t.title ?? cur.title}, ${t.notes ?? cur.notes ?? ''}, ${'due' in t ? t.due : dayOf(cur.due)}, false, ${at.status}, ${at.done}, ${at.done ? new Date().toISOString() : null}, ${at.project_id}, ${at.household_id}, ${at.assignee_id}, ${'remind_at' in t ? t.remind_at : cur.remind_at ?? null}, ${acctId ?? null}) returning id`);
    if (missing) await logEvent(ctx, copy.id, 'google', `${missing} has no Google account linked, so this stays on the household one.`);
    if (acctId) await afterSave(deps, trySync(ctx, acctId, deps));
    await deleteTask(ctx, { id }, deps);
    await logEvent(ctx, copy.id, 'created', 'Moved from Google Tasks');
    if (at.assignee_id && at.assignee_id !== ctx.person.uid) await nudge(ctx, at.assignee_id, t.title ?? cur.title, deps);
    return { ok: true, id: copy.id };
  }
  await ctx.as((tx) => tx`update tasks.items set
      title = coalesce(${t.title ?? null}, title),
      notes = coalesce(${t.notes ?? null}, notes),
      due = case when ${'due' in t} then ${t.due ?? null}::date else due end,
      done = ${at.done},
      done_at = case when ${at.done === cur.done} then done_at when ${at.done} then now() else null end,
      status = ${at.status},
      project_id = ${at.project_id},
      household_id = ${at.household_id},
      assignee_id = ${at.assignee_id},
      account_id = ${acctId},
      google_id = case when ${moved} then null else google_id end,
      list_id = case when ${moved} then null else list_id end,
      synced_at = case when ${moved} then null else synced_at end,
      shared = coalesce(${t.shared ?? null}, shared),
      remind_at = case when ${'remind_at' in t} then ${t.remind_at ?? null}::timestamptz else remind_at end,
      reminded_at = case when ${'remind_at' in t} then null else reminded_at end,
      updated_at = now()
    where id = ${id}`);
  if (at.status !== cur.status) await logEvent(ctx, id, 'status', at.status);
  if (at.assignee_id !== cur.assignee_id || at.household_id !== cur.household_id) {
    await logEvent(ctx, id, 'owner', at.assignee_id || 'household');
    if (at.assignee_id && at.assignee_id !== ctx.person.uid) await nudge(ctx, at.assignee_id, t.title ?? cur.title, deps);
  }
  if (missing) await logEvent(ctx, id, 'google', `${missing} has no Google account linked, so this stays where it is.`);
  if (moved) {
    // Create it on the new account first; the old Google copy goes only after that worked.
    const tomb = cur.google_id ? await ctx.as(async (tx) => {
      const [row] = await tx`insert into tasks.items (title, notes, household_id, status, account_id, google_id, list_id, deleted, updated_at, synced_at)
        values (${cur.title}, '', ${cur.household_id}, ${cur.status}, ${cur.account_id}, ${cur.google_id}, ${cur.list_id}, true, now() - interval '1 second', now()) returning id`;
      return row?.id;
    }).catch((e) => { console.warn('[tasks move]', e.message); return null; }) : null;
    await afterSave(deps, finishMove(ctx, { id, to: acctId, from: cur.account_id, tomb }, deps));
  } else if (acctId) await afterSave(deps, trySync(ctx, acctId, deps));
  return { ok: true };
}

/** The second half of moving a task to another Google account: once the new one has it, the old one lets go. */
async function finishMove(ctx, { id, to, from, tomb }, deps) {
  await trySync(ctx, to, deps);
  const [row] = await ctx.as((tx) => tx`select google_id from tasks.items where id = ${id}`).catch(() => []);
  if (!row?.google_id) return; // not on the new account yet: the old copy stays, nothing is lost
  if (tomb) {
    await ctx.as((tx) => tx`update tasks.items set updated_at = now() where id = ${tomb}`).catch(() => {});
    await trySync(ctx, from, deps);
  }
}

/** Change several tasks the same way: { ids, ...fields }. Returns { ok, ids } (new ids where a task was copied). */
export async function changeMany(ctx, input, deps = {}) {
  const ids = (Array.isArray(input.ids) ? input.ids : []).filter(Boolean).slice(0, 100);
  if (!ids.length) throw new TaskError(400, 'Pick some tasks first.');
  const { ids: _ignore, ...fields } = input;
  const out = [];
  for (const id of ids) out.push((await changeTask(ctx, { ...fields, id }, deps)).id || id);
  return { ok: true, ids: out };
}

/**
 * Delete a task. A Google one is removed from Google on the next sync (now, if
 * Google answers). Any other goes to the trash for 30 days (restoreTask).
 */
export async function deleteTask(ctx, input, deps = {}) {
  const id = input.id;
  if (!id) throw new TaskError(400, 'Which task?');
  const [cur] = await ctx.as((tx) => tx`select id, account_id, google_id from tasks.items where id = ${id}`);
  if (!cur) return { ok: true };
  if (cur.account_id) {
    await ctx.as((tx) => tx`update tasks.items set deleted = true, updated_at = now() where id = ${id}`);
    await afterSave(deps, trySync(ctx, cur.account_id, deps));
  } else {
    await ctx.as((tx) => tx`update tasks.items set deleted = true, deleted_at = now(), updated_at = now() where id = ${id}`);
  }
  return { ok: true };
}

/** Delete several: { ids }. */
export async function deleteMany(ctx, input, deps = {}) {
  const ids = (Array.isArray(input.ids) ? input.ids : [input.id]).filter(Boolean).slice(0, 100);
  for (const id of ids) await deleteTask(ctx, { id }, deps);
  return { ok: true };
}

/** Bring a deleted task back (only ones that never reached Google). */
export async function restoreTask(ctx, input) {
  const id = input.id;
  if (!id) throw new TaskError(400, 'Which task?');
  const rows = await ctx.as((tx) => tx`update tasks.items set deleted = false, deleted_at = null, updated_at = now()
    where id = ${id} and deleted and account_id is null returning id`);
  if (!rows.length) throw new TaskError(404, 'That task can’t be brought back.');
  return { ok: true };
}

/* --------------------------------------------------------- projects -- */

function projectFields(input, { partial = false } = {}) {
  const out = {};
  if (!partial || 'name' in input) {
    const name = clip(input.name, 60).trim();
    if (!name) throw new TaskError(400, 'Give the project a name.');
    out.name = name;
  }
  if ('color' in input) {
    if (!COLOR_RE.test(String(input.color))) throw new TaskError(400, 'Pick the color again.');
    out.color = input.color;
  }
  if ('icon' in input) {
    if (!PROJECT_ICONS.includes(input.icon)) throw new TaskError(400, 'Pick the icon again.');
    out.icon = input.icon;
  }
  if ('archived' in input) out.archived = Boolean(input.archived);
  if ('remind_at' in input) out.remind_at = remindAt(input.remind_at);
  if ('sort' in input) out.sort = Math.max(0, Math.min(999, Number(input.sort) | 0));
  return out;
}

/** A new project: the household's (`shared` true, the default when you have one) or just yours. */
export async function createProject(ctx, input, { hid = householdOf } = {}) {
  const f = projectFields(input);
  const home = input.shared === false ? null : await Promise.resolve(hid(ctx.person.uid)).catch(() => null);
  if (input.shared !== false && !home) throw new TaskError(400, 'Join a household in Settings to share a project.');
  try {
    const [row] = await ctx.as((tx) => tx`insert into tasks.projects (name, color, icon, household_id, remind_at)
      values (${f.name}, ${f.color || '#b5473a'}, ${f.icon || 'folder'}, ${home}, ${f.remind_at ?? null}) returning id`);
    return { id: row.id };
  } catch (e) {
    if (/duplicate|unique/i.test(e.message)) throw new TaskError(400, 'The household already has a project with that name.');
    throw e;
  }
}

export async function changeProject(ctx, input) {
  if (!input.id) throw new TaskError(400, 'Which project?');
  const f = projectFields(input, { partial: true });
  const rows = await ctx.as((tx) => tx`update tasks.projects set
      name = coalesce(${f.name ?? null}, name), color = coalesce(${f.color ?? null}, color), icon = coalesce(${f.icon ?? null}, icon),
      archived = coalesce(${f.archived ?? null}, archived), sort = coalesce(${f.sort ?? null}, sort),
      remind_at = case when ${'remind_at' in f} then ${f.remind_at ?? null}::timestamptz else remind_at end,
      reminded_at = case when ${'remind_at' in f} then null else reminded_at end
    where id = ${input.id} returning id`);
  if (!rows.length) throw new TaskError(404, 'That project is gone.');
  return { ok: true };
}

/* ------------------------------------------------------------- sync -- */

/** Send what changed in Hive to Google. */
export async function push(ctx, account, token, { f = fetch } = {}) {
  const rows = await ctx.as((tx) => tx`select id, title, notes, due, done, list_id, google_id, deleted from tasks.items
    where account_id = ${account.id} and (google_id is null or synced_at is null or updated_at > synced_at) limit 200`);
  let sent = 0, failed = 0;
  // One task Google refuses must not hold the rest back: each is tried on its own and the failed ones wait for the next sync.
  for (const r of rows) {
    try {
      if (r.deleted) {
        if (r.google_id) await g(f, token, 'DELETE', `/lists/${encodeURIComponent(r.list_id || '@default')}/tasks/${encodeURIComponent(r.google_id)}`);
        await ctx.as((tx) => tx`delete from tasks.items where id = ${r.id}`);
      } else if (!r.google_id) {
        const made = await g(f, token, 'POST', '/lists/@default/tasks', toGoogle(r));
        const listId = '@default';
        await ctx.as((tx) => tx`update tasks.items set google_id = ${made.id}, list_id = ${listId}, synced_at = clock_timestamp() where id = ${r.id}`);
      } else {
        const url = `/lists/${encodeURIComponent(r.list_id || '@default')}/tasks/${encodeURIComponent(r.google_id)}`;
        // Google is the source of truth: if its copy changed after Hive's, take Google's instead of overwriting it.
        const theirs = await g(f, token, 'GET', url).catch((e) => { if (e.google === 404 || e.google === 410) return { deleted: true }; throw e; });
        if (theirs.deleted) { await ctx.as((tx) => tx`delete from tasks.items where id = ${r.id}`); continue; }
        if (theirs.updated && r.updated_at && new Date(theirs.updated) > new Date(r.updated_at)) {
          await takeFromGoogle(ctx, r.id, theirs, r.list_id);
          continue;
        }
        await g(f, token, 'PATCH', url, toGoogle(r));
        await ctx.as((tx) => tx`update tasks.items set synced_at = clock_timestamp() where id = ${r.id}`);
      }
      sent++;
    } catch (e) {
      failed++;
      console.warn('[tasks push]', r.id, e.status || '', e.message);
    }
  }
  return failed ? { sent, failed } : sent;
}

/** Put Google's version of a task into the Hive row that is waiting on a push. */
async function takeFromGoogle(ctx, id, t, listId) {
  const done = t.status === 'completed';
  const doneAt = done ? iso(t.completed || t.updated) : null;
  await ctx.as((tx) => tx`update tasks.items set title = ${clip(t.title, 500) || 'Untitled'}, notes = ${clip(t.notes, 8000)}, due = ${dayOf(t.due)},
      done = ${done}, done_at = ${doneAt}, status = case when ${done} then 'done' when status = 'done' then 'todo' else status end, list_id = ${listId}, updated_at = now(), synced_at = clock_timestamp() + interval '1 millisecond'
    where id = ${id}`);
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
          await ctx.as((tx) => tx`insert into tasks.items (title, notes, due, done, done_at, account_id, list_id, google_id, synced_at, status)
            values (${clip(t.title, 500)}, ${clip(t.notes, 8000)}, ${dayOf(t.due)}, ${done}, ${doneAt}, ${account.id}, ${list.id}, ${t.id}, clock_timestamp(), ${done ? 'done' : 'todo'})
            on conflict do nothing`);
          took++;
        } else if (!local.synced_at || new Date(local.updated_at) > new Date(local.synced_at)) {
          continue; // Hive has a newer change on its way; Hive wins.
        } else if (t.deleted) {
          await ctx.as((tx) => tx`delete from tasks.items where id = ${local.id}`);
          took++;
        } else if (new Date(t.updated) > new Date(local.synced_at)) {
          await ctx.as((tx) => tx`update tasks.items set title = ${clip(t.title, 500) || local.title}, notes = ${clip(t.notes, 8000)}, due = ${dayOf(t.due)},
              done = ${done}, done_at = ${doneAt}, status = case when ${done} then 'done' when status = 'done' then 'todo' else status end, list_id = ${list.id}, updated_at = now(), synced_at = clock_timestamp() + interval '1 millisecond'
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
    const pushed = await push(ctx, account, token, { f });
    const took = await pull(ctx, account, token, { f });
    return typeof pushed === 'object' ? { ...pushed, took } : { sent: pushed, took };
  } finally {
    await ctx.as((tx) => tx`update google.accounts set tasks_syncing_at = null where id = ${account.id}`).catch(() => {});
  }
}

/**
 * Let the Google sync finish after the answer is sent (`deps.later` is the
 * host's waitUntil), so saving never waits on Google. Without one (tests,
 * scripts) it is awaited, as before. The promise never rejects: trySync catches.
 */
async function afterSave(deps, work) {
  if (typeof deps.later === 'function') { deps.later(work); return; }
  await work;
}

/** Right after a change: best effort. If another sync is running, try again shortly; a failure leaves the change waiting for the next sync. */
async function trySync(ctx, accountId, { f = fetch, den, members, contextOf, wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  try {
    // The account may be a housemate's (ranch@ belongs to whoever linked it): sync it as its owner, so a tick from anyone reaches Google.
    const actor = await actorFor(ctx, accountId, { members, contextOf });
    if (!actor) { console.warn('[tasks sync] nobody here owns account', accountId); return false; }
    const useDen = actor === ctx || !actor.fetchApp ? den : denFor(actor);
    for (let i = 0; i < 3; i++) {
      const r = await syncAccount(actor, { id: accountId }, { f, den: useDen });
      if (!r.skipped) return true;
      await wait(1500);
    }
  } catch (e) { console.error('[tasks sync]', e.message); }
  return false;
}

/** Sync every working account with Tasks on. Returns problems to show, never throws for one account. */
const withTimeout = (f, ms) => (url, init = {}) => f(url, { ...init, signal: init.signal || AbortSignal.timeout(ms) });

/**
 * Household tasks made where no Google account could take them (a household
 * screen has none of its own, and tasks from before the household account was
 * linked) are put on the household account now, so they reach Google on this
 * sync. Only runs for someone who has that account.
 */
export async function adoptHouseholdTasks(ctx) {
  const house = await householdAccount(ctx);
  if (!house) return 0;
  const rows = await ctx.as((tx) => tx`update tasks.items set account_id = ${house.id}
    where household_id is not null and account_id is null and not deleted and not done returning id`);
  return rows.length;
}

export async function syncAll(ctx, { f = fetch, den } = {}) {
  f = withTimeout(f, 8000);
  await adoptHouseholdTasks(ctx).catch((e) => console.warn('[tasks adopt]', e.message));
  // A task moved to another Google account leaves its old Google copy behind until the new one has it; if that second step never ran, let go of it now.
  await ctx.as((tx) => tx`update tasks.items set updated_at = now() where deleted and google_id is not null and updated_at <= synced_at and synced_at < now() - interval '15 minutes'`).catch(() => {});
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
