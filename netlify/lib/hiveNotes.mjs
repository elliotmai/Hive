/*
 * Hive Notes (netlify/functions/notes.mjs, src/hive/Notes.jsx): a person's own
 * notes and checklists, kept in Hive. A checklist is lines like "- [ ] milk"
 * and "- [x] eggs" in the body. A note is private unless that note's
 * "Household can see this note" switch is on; the household's shared notes
 * are read as the owner (their own row security), for looking, not changing.
 */
export const COLORS = ['yellow', 'mint', 'coral', 'sky', 'lilac'];

export class NoteError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const clip = (v, n) => String(v ?? '').replace(/\s+$/, '').slice(0, n);

/** Labels: trimmed, no "#", lower-cased, unique, at most 12 of 30 characters. */
export function cleanLabels(v) {
  const list = Array.isArray(v) ? v : String(v ?? '').split(',');
  const out = [];
  for (const raw of list) {
    const l = String(raw).replace(/^#+/, '').trim().toLowerCase().slice(0, 30);
    if (l && !out.includes(l)) out.push(l);
  }
  return out.slice(0, 12);
}

/** The fields of a note from what the page sent; `partial` keeps only those given. Throws a 400 saying what's wrong. */
export function noteFields(input, { partial = false } = {}) {
  const out = {};
  if (!partial || 'title' in input) out.title = clip(input.title, 200).trim();
  if (!partial || 'body' in input) out.body = clip(input.body, 20000);
  if ('labels' in input) out.labels = cleanLabels(input.labels);
  for (const k of ['pinned', 'archived', 'shared']) if (k in input) out[k] = Boolean(input[k]);
  if ('color' in input) {
    if (input.color != null && input.color !== '' && !COLORS.includes(input.color)) throw new NoteError(400, 'Pick one of the paper colors.');
    out.color = input.color || null;
  }
  if (!partial && !out.title && !out.body) throw new NoteError(400, 'Write something first.');
  if (partial && 'title' in out && 'body' in out && !out.title && !out.body) throw new NoteError(400, 'A note can’t be empty. Delete it instead.');
  return out;
}

/** One person's notes, newest first, pinned on top. `only` keeps what the household may see. */
export async function readOwner(ctx, owner, { only = false } = {}) {
  const rows = await ctx.as((tx) => (only
    ? tx`select * from notes.items
         where shared and not archived order by pinned desc, updated_at desc limit 500`
    : tx`select * from notes.items
         order by pinned desc, updated_at desc limit 1000`));
  // select * so the list still loads on a database that hasn't had the board columns added yet
  return rows.map(({ id, title, body, labels, pinned, archived, shared, board_x = null, board_y = null, color = null, updated_at }) => ({
    id, title, body, labels, pinned, archived, shared, board_x, board_y, color, updated_at, owner: owner.name || '', mine: Boolean(owner.me),
  }));
}

/** Your notes, plus the household's shared ones when `household` is set. */
export async function load(ctx, { household = false } = {}, { members, contextOf } = {}) {
  const jobs = [readOwner(ctx, { name: ctx.person.name || '', me: true })];
  if (household && members && contextOf) {
    for (const m of await members(ctx.person.uid)) {
      if (m.id === ctx.person.uid) continue;
      const mctx = contextOf({ uid: m.id, email: m.email, email_verified: true, name: m.name });
      jobs.push(readOwner(mctx, { name: m.name, me: false }, { only: true }).catch(() => []));
    }
  }
  return { notes: (await Promise.all(jobs)).flat() };
}

export async function createNote(ctx, input) {
  const n = noteFields(input);
  const [row] = await ctx.as((tx) => (n.color
    ? tx`insert into notes.items (title, body, labels, pinned, shared, color)
      values (${n.title}, ${n.body}, ${n.labels ?? []}, ${n.pinned ?? false}, ${n.shared ?? false}, ${n.color}) returning id`
    : tx`insert into notes.items (title, body, labels, pinned, shared)
      values (${n.title}, ${n.body}, ${n.labels ?? []}, ${n.pinned ?? false}, ${n.shared ?? false}) returning id`));
  return { id: row.id };
}

/** A board position: a finite number in 0..20000, rounded; null clears it (the board places the note itself). */
export function boardSpot(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new NoteError(400, 'That spot on the board isn’t a number.');
  return Math.round(Math.min(20000, Math.max(0, n)));
}

/**
 * Change a note. Only the fields given change. Moving a note on the board
 * (x, y only) doesn't count as changing it, so it keeps its place in the list.
 */
export async function changeNote(ctx, input) {
  if (Array.isArray(input.moves)) return moveNotes(ctx, input.moves);
  if (!input.id) throw new NoteError(400, 'Which note?');
  const n = noteFields(input, { partial: true });
  const moving = 'x' in input || 'y' in input;
  const x = moving ? boardSpot(input.x) : null;
  const y = moving ? boardSpot(input.y) : null;
  if (moving && !Object.keys(n).length) {
    const rows = await ctx.as((tx) => tx`update notes.items set board_x = ${x}, board_y = ${y} where id = ${input.id} returning id`);
    if (!rows.length) throw new NoteError(404, 'That note is gone.');
    return { ok: true };
  }
  const [cur] = await ctx.as((tx) => tx`select id, title, body from notes.items where id = ${input.id}`);
  if (!cur) throw new NoteError(404, 'That note is gone.');
  const title = 'title' in n ? n.title : cur.title;
  const body = 'body' in n ? n.body : cur.body;
  if (!title && !body) throw new NoteError(400, 'A note can’t be empty. Delete it instead.');
  await ctx.as((tx) => tx`update notes.items set title = ${title}, body = ${body},
      labels = coalesce(${n.labels ?? null}::text[], labels), pinned = coalesce(${n.pinned ?? null}, pinned),
      archived = coalesce(${n.archived ?? null}, archived), shared = coalesce(${n.shared ?? null}, shared),
      updated_at = now()
    where id = ${input.id}`);
  if ('color' in n) await ctx.as((tx) => tx`update notes.items set color = ${n.color ?? null} where id = ${input.id}`);
  if (moving) await ctx.as((tx) => tx`update notes.items set board_x = ${x}, board_y = ${y} where id = ${input.id}`);
  return { ok: true };
}

/** Put several notes on the board at once (Tidy, and its Undo): [{ id, x, y }], at most 1000. */
export async function moveNotes(ctx, moves) {
  if (moves.length > 1000) throw new NoteError(400, 'Too many notes to move at once.');
  const list = moves.map((m) => ({ id: String(m?.id || ''), x: boardSpot(m?.x), y: boardSpot(m?.y) }));
  if (list.some((m) => !m.id)) throw new NoteError(400, 'Which note?');
  await ctx.as(async (tx) => {
    for (const m of list) await tx`update notes.items set board_x = ${m.x}, board_y = ${m.y} where id = ${m.id}`;
  });
  return { ok: true, moved: list.length };
}

export async function deleteNote(ctx, input) {
  if (!input.id) throw new NoteError(400, 'Which note?');
  await ctx.as((tx) => tx`delete from notes.items where id = ${input.id}`);
  return { ok: true };
}
