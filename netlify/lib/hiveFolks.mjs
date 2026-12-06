/*
 * Hive Folks (netlify/functions/folks.mjs, src/hive/Folks.jsx): a private
 * memory of the people who matter: their dates, what they told you, what to
 * give them. Everything is its owner's alone (row security in
 * supabase/migrations/20261206100000_folks.sql); nothing is shared yet.
 * The server tells a page's four kinds of thing apart by `what`:
 * person, date, note and gift (a date's or note's own `kind` is separate).
 */
export class FolksError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const clip = (v, n) => String(v ?? '').replace(/\s+$/, '').slice(0, n);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const int = (v, lo, hi, what) => {
  if (v === null || v === '' || v === undefined) return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < lo || n > hi) throw new FolksError(400, `${what} must be a whole number from ${lo} to ${hi}.`);
  return n;
};
const dateOnly = (v, what) => {
  if (v === null || v === '' || v === undefined) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v)) || Number.isNaN(Date.parse(`${v}T00:00:00Z`))) throw new FolksError(400, `${what} must be a date.`);
  return String(v);
};
const oneOf = (list, what, dflt) => (v) => {
  if (v === undefined && dflt) return dflt;
  if (!list.includes(v)) throw new FolksError(400, `${what} must be one of: ${list.join(', ')}.`);
  return v;
};
const required = (fn, msg) => (v) => { const out = fn(v); if (out === '' || out === null) throw new FolksError(400, msg); return out; };
const text = (n) => (v) => clip(v, n).trim();
const personId = (v) => { if (!UUID.test(String(v ?? ''))) throw new FolksError(400, 'Which person?'); return v; };

/** A month and day that can exist (Feb 29 allowed). */
export function checkDay(month, day) {
  const longest = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  if (!longest || day > longest) throw new FolksError(400, 'That day isn’t on the calendar.');
}

/* Each kind: its table, the fields a page may send (with how to tidy each), and the ones a new row must have. */
export const KINDS = {
  person: {
    table: 'people',
    fields: {
      name: required(text(120), 'Add a name first.'),
      relationship: text(60),
      reach_every_days: (v) => int(v, 7, 730, 'Reach out every'),
      last_talked: (v) => dateOnly(v, 'Last talked'),
      archived: Boolean,
    },
    need: ['name'],
  },
  date: {
    table: 'dates',
    fields: {
      person_id: personId,
      kind: oneOf(['birthday', 'anniversary', 'other'], 'kind', 'birthday'),
      label: text(60),
      month: required((v) => int(v, 1, 12, 'Month'), 'Pick a month.'),
      day: required((v) => int(v, 1, 31, 'Day'), 'Pick a day.'),
      year: (v) => int(v, 1900, 2200, 'Year'),
    },
    need: ['person_id', 'month', 'day'],
  },
  note: {
    table: 'notes',
    fields: {
      person_id: personId,
      kind: oneOf(['told', 'likes', 'dislikes', 'size', 'allergy', 'address'], 'kind', 'told'),
      body: required(text(2000), 'Write something first.'),
    },
    need: ['person_id', 'body'],
  },
  gift: {
    table: 'gifts',
    fields: {
      person_id: personId,
      title: required(text(200), 'What is the gift?'),
      link: text(500),
      price: (v) => {
        if (v === null || v === '' || v === undefined) return null;
        const n = Number(v);
        if (!Number.isFinite(n) || n < 0 || n > 1e7) throw new FolksError(400, 'Price must be a number.');
        return Math.round(n * 100) / 100;
      },
      status: oneOf(['idea', 'bought', 'given'], 'status', 'idea'),
      year: (v) => int(v, 1900, 2200, 'Year'),
      reaction: text(500),
    },
    need: ['person_id', 'title'],
  },
};

/** The columns of a kind from what the page sent; `partial` keeps only those given (and never moves a row to another person). */
export function fieldsFor(kind, input, { partial = false } = {}) {
  const spec = KINDS[kind];
  if (!spec) throw new FolksError(400, 'What kind of thing is this?');
  const row = {};
  for (const [k, clean] of Object.entries(spec.fields)) {
    if (partial && (k === 'person_id' || !(k in input))) continue;
    if (!partial || k in input) row[k] = clean(input[k]);
  }
  if (!partial) for (const k of spec.need) if (row[k] === undefined || row[k] === null || row[k] === '') throw new FolksError(400, 'Something is missing.');
  if (kind === 'date' && row.month && row.day) checkDay(row.month, row.day);
  if (!partial && kind === 'gift' && row.status === 'given' && !row.year) row.year = new Date().getUTCFullYear();
  if (partial && !Object.keys(row).length) throw new FolksError(400, 'Nothing to change.');
  return row;
}

/** All of your people and what is kept about them. A person's whole life fits in a few rows, so one read. */
export async function load(ctx) {
  const [people, dates, notes, gifts] = await ctx.as((tx) => Promise.all([
    tx`select id, name, relationship, reach_every_days, last_talked, archived, created_at from folks.people order by lower(name) limit 2000`,
    tx`select id, person_id, kind, label, month, day, year from folks.dates limit 6000`,
    tx`select id, person_id, kind, body, created_at from folks.notes order by created_at desc limit 8000`,
    tx`select id, person_id, title, link, price, status, year, reaction, created_at from folks.gifts order by created_at desc limit 8000`,
  ]));
  return { people, dates, notes, gifts };
}

export async function create(ctx, input) {
  const kind = input.what;
  const row = fieldsFor(kind, input);
  const { table } = KINDS[kind];
  const [made] = await ctx.as(async (tx) => {
    // A child may only hang off one of your own people (row security checks this too).
    if (row.person_id) {
      const [p] = await tx`select id from folks.people where id = ${row.person_id}`;
      if (!p) throw new FolksError(404, 'That person is gone.');
    }
    return tx`insert into folks.${tx(table)} ${tx(row)} returning id`;
  });
  return { id: made.id };
}

export async function change(ctx, input) {
  if (!UUID.test(String(input.id ?? ''))) throw new FolksError(400, 'Which one?');
  const kind = input.what;
  const row = fieldsFor(kind, input, { partial: true });
  const { table } = KINDS[kind];
  const done = await ctx.as((tx) => (kind === 'person'
    ? tx`update folks.people set ${tx(row)}, updated_at = now() where id = ${input.id} returning id`
    : tx`update folks.${tx(table)} set ${tx(row)} where id = ${input.id} returning id`));
  if (!done.length) throw new FolksError(404, 'That is gone.');
  return { ok: true };
}

export async function remove(ctx, input) {
  if (!UUID.test(String(input.id ?? ''))) throw new FolksError(400, 'Which one?');
  const spec = KINDS[input.what];
  if (!spec) throw new FolksError(400, 'What kind of thing is this?');
  await ctx.as((tx) => tx`delete from folks.${tx(spec.table)} where id = ${input.id}`);
  return { ok: true };
}

/** Claim a reminder so it is sent once: true the first time, false when it was already sent. */
export async function claimPing(ctx, key) {
  const rows = await ctx.as((tx) => tx`insert into folks.pings (user_id, key) values (${ctx.person.uid}, ${key})
    on conflict (user_id, key) do nothing returning key`);
  return rows.length > 0;
}
