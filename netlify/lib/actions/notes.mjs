/*
 * Hive Notes through the chatbot: the caller's own cards and checklists
 * (netlify/lib/hiveNotes.mjs, row security). Only the caller's own notes are
 * read or changed, never the household's shared ones. A change is only
 * drafted, as every write tool is. A checklist is body lines "- [ ] milk".
 */
import { NoteError, changeNote, cleanLabels, createNote, deleteNote, readOwner } from '../hiveNotes.mjs';
import { clip } from './util.mjs';

const mine = (ctx) => readOwner(ctx, { name: ctx.person.name || '', me: true });
const head = (n) => n.title || clip(String(n.body).split('\n')[0], 60);
const line = (n) => `- ${n.pinned ? '[pinned] ' : ''}${n.archived ? '[archived] ' : ''}${head(n)}${n.labels?.length ? ` #${n.labels.join(' #')}` : ''}${n.shared ? ' (shared with the household)' : ''} · id ${n.id}${n.body && n.title ? `\n    ${clip(n.body, 300).replace(/\n/g, '\n    ')}` : ''}`;

/** The one note a title or id means, or why not. */
function findNote(notes, a) {
  if (a.id) {
    const n = notes.find((x) => x.id === a.id);
    return n ? { note: n } : { error: 'No note of yours has that id.' };
  }
  const q = clip(a.title, 200).toLowerCase();
  if (!q) return { error: 'Give the note id or its title.' };
  const live = notes.filter((n) => !n.archived);
  const exact = live.filter((n) => n.title.toLowerCase() === q);
  const hits = exact.length ? exact : live.filter((n) => `${n.title}\n${n.body}`.toLowerCase().includes(q));
  if (hits.length === 1) return { note: hits[0] };
  if (!hits.length) return { error: `No note matches "${clip(a.title, 80)}".` };
  return { error: `More than one note matches: ${hits.slice(0, 8).map((n) => `"${head(n)}" (id ${n.id})`).join(', ')}. Use the id.` };
}

export const actions = [
  {
    name: 'note_list',
    title: 'Your Hive notes',
    description: "The caller's own Hive Notes (cards and checklists): newest first, pinned on top. Give `search` to find words in a title or body, or `label` for one drawer. Archived notes only when asked. Never the household's shared notes.",
    inputSchema: {
      type: 'object',
      properties: {
        search: { type: 'string', maxLength: 200 },
        label: { type: 'string', maxLength: 30 },
        include_archived: { type: 'boolean', default: false },
      },
    },
    async run(ctx, a) {
      let list = await mine(ctx);
      if (!a.include_archived) list = list.filter((n) => !n.archived);
      const label = a.label ? cleanLabels([a.label])[0] : '';
      if (label) list = list.filter((n) => n.labels.includes(label));
      const q = clip(a.search, 200).toLowerCase();
      if (q) list = list.filter((n) => `${n.title}\n${n.body}\n${n.labels.join(" ")}`.toLowerCase().includes(q));
      if (!list.length) return q || label ? 'No notes match.' : 'No notes yet.';
      return `${list.length} note${list.length === 1 ? '' : 's'}${list.length > 25 ? ' (first 25)' : ''}:\n${list.slice(0, 25).map(line).join('\n')}`;
    },
  },
  {
    name: 'note_add',
    title: 'Add a Hive note',
    description: 'Draft a new Notes card. For a checklist put one line per item in body as "- [ ] milk". Optional labels (drawers) and pin.',
    write: true,
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', maxLength: 200 },
        body: { type: 'string', maxLength: 20000 },
        labels: { type: 'array', items: { type: 'string', maxLength: 30 }, maxItems: 12 },
        pinned: { type: 'boolean' },
      },
    },
    async prepare(ctx, a) {
      const fields = { title: clip(a.title, 200).trim(), body: clip(a.body, 20000), labels: cleanLabels(a.labels), pinned: Boolean(a.pinned) };
      if (!fields.title && !fields.body) return { error: 'Give the note a title or some text.' };
      const dupe = (await mine(ctx)).find((n) => !n.archived && fields.title && n.title.toLowerCase() === fields.title.toLowerCase());
      return {
        plan: { kind: 'note-write', what: 'add', fields, done: `Added the note "${head(fields)}".` },
        summary: `Add a note: "${head(fields)}"${fields.labels.length ? ` in ${fields.labels.map((l) => `#${l}`).join(' ')}` : ''}${fields.title && fields.body ? `: ${clip(fields.body, 200)}` : ''}`,
        warnings: dupe ? [`A note called "${dupe.title}" already exists.`] : [],
      };
    },
  },
  {
    name: 'note_change',
    title: 'Change, archive or delete a Hive note',
    description: 'Draft changing a note: new title or body (to tick or add checklist lines send the whole new body), labels, pin, archive, or delete it. Find it by id (from note_list) or title. Read it with note_list first so you edit its real text.',
    write: true,
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        title: { type: 'string', maxLength: 200, description: 'Find the note by this title when there is no id.' },
        new_title: { type: 'string', maxLength: 200 },
        body: { type: 'string', maxLength: 20000, description: 'The whole new body.' },
        labels: { type: 'array', items: { type: 'string', maxLength: 30 }, maxItems: 12 },
        pinned: { type: 'boolean' },
        archived: { type: 'boolean' },
        delete: { type: 'boolean', description: 'Remove the note for good.' },
      },
    },
    async prepare(ctx, a) {
      const f = findNote(await mine(ctx), a);
      if (f.error) return f;
      const n = f.note;
      if (a.delete) return { plan: { kind: 'note-write', what: 'delete', id: n.id, done: `Deleted the note "${head(n)}".` }, summary: `Delete the note "${head(n)}"`, warnings: [] };
      const fields = {};
      if (a.new_title !== undefined) fields.title = clip(a.new_title, 200).trim();
      if (a.body !== undefined) fields.body = clip(a.body, 20000);
      if (a.labels !== undefined) fields.labels = cleanLabels(a.labels);
      if (a.pinned !== undefined) fields.pinned = Boolean(a.pinned);
      if (a.archived !== undefined) fields.archived = Boolean(a.archived);
      if (!Object.keys(fields).length) return { error: 'Nothing to change: give new_title, body, labels, pinned, archived or delete.' };
      if (('title' in fields ? fields.title : n.title) === '' && ('body' in fields ? fields.body : n.body) === '') return { error: 'A note cannot be empty. Delete it instead.' };
      const shown = Object.entries(fields).map(([k, v]) => `${k} → ${typeof v === 'string' ? clip(v, 120) : Array.isArray(v) ? v.join(', ') || '(none)' : v}`).join('; ');
      return { plan: { kind: 'note-write', what: 'change', id: n.id, fields, done: `Updated the note "${head(n)}".` }, summary: `Change the note "${head(n)}": ${shown}`, warnings: [] };
    },
  },
];

/** Save a confirmed Notes draft, as the person. */
export async function commitNote(ctx, p) {
  try {
    if (p.what === 'add') await createNote(ctx, p.fields);
    else if (p.what === 'change') await changeNote(ctx, { id: p.id, ...p.fields });
    else if (p.what === 'delete') await deleteNote(ctx, { id: p.id });
    else throw new Error('That draft asks for something Hive does not do in Notes');
  } catch (e) {
    if (e instanceof NoteError) throw new Error(e.message);
    throw e;
  }
  return p.done;
}
