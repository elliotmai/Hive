/*
 * Folks through the chatbot: who has a date coming up, who is due a
 * catch-up, what is kept about one person, and a quick way to save a note or
 * a gift idea ("tell Claude: Mark is getting a puppy"). Everything is the
 * caller's own (netlify/lib/hiveFolks.mjs, row security); nothing here sees
 * anyone else's people. A change is only drafted, as every write tool is.
 */
import { create, load } from '../hiveFolks.mjs';
import { dateName, dayLabel, gapLabel, reachOuts, upcoming, whenLabel } from '../../../src/hive/folksModel.js';
import { clip, todayIn } from './util.mjs';

const NOTE_KINDS = ['told', 'likes', 'dislikes', 'size', 'allergy', 'address'];

/** The one person a name means, or why not. Whole name first, then a unique part of one. */
export function findPerson(people, name) {
  const q = clip(name, 120).toLowerCase();
  if (!q) return { error: 'Say which person.' };
  const live = people.filter((p) => !p.archived);
  const exact = live.filter((p) => p.name.toLowerCase() === q);
  const hits = exact.length ? exact : live.filter((p) => p.name.toLowerCase().includes(q));
  if (hits.length === 1) return { person: hits[0] };
  if (!hits.length) return { error: `No one called "${clip(name, 120)}" is in Folks. Add them in Hive first (Folks, Add person), then try again.` };
  return { error: `More than one person matches "${clip(name, 120)}": ${hits.map((p) => p.name).join(', ')}. Use the full name.` };
}

/** Everything kept about one person, as plain lines. */
function personText(data, p) {
  const lines = [`${p.name}${p.relationship ? ` (${p.relationship})` : ''}`];
  for (const d of data.dates.filter((x) => x.person_id === p.id)) lines.push(`- ${dateName(d)}: ${dayLabel(d)}${d.year ? `, ${d.year}` : ''}`);
  if (p.last_talked) lines.push(`- Last talked: ${p.last_talked}`);
  for (const n of data.notes.filter((x) => x.person_id === p.id).slice(0, 8)) lines.push(`- Note (${n.kind}, ${String(n.created_at).slice(0, 10)}): ${n.body}`);
  for (const g of data.gifts.filter((x) => x.person_id === p.id)) {
    lines.push(`- Gift ${g.status}${g.year ? ` ${g.year}` : ''}: ${g.title}${g.price ? ` ($${g.price})` : ''}${g.reaction ? `, ${g.reaction}` : ''}`);
  }
  return lines.join('\n');
}

export const actions = [
  {
    name: 'folks_people',
    title: 'Your people in Folks',
    description: "Who in the caller's Folks has a birthday or other date coming up, and who is due a catch-up. Give a name to read everything kept about one person (dates, notes, gift ideas and gifts given). Private to the caller.",
    inputSchema: {
      type: 'object',
      properties: {
        person: { type: 'string', maxLength: 120, description: 'A name, to read one person in full.' },
        days: { type: 'integer', minimum: 1, maximum: 120, default: 30, description: 'How far ahead to look for dates.' },
      },
    },
    async run(ctx, a) {
      const data = await load(ctx);
      if (clip(a.person, 120)) {
        const f = findPerson(data.people, a.person);
        return f.error ? { error: f.error } : personText(data, f.person);
      }
      if (!data.people.length) return 'Nobody is in Folks yet.';
      const today = todayIn(ctx.tz, ctx.now());
      const days = Number.isInteger(a.days) ? Math.min(Math.max(a.days, 1), 120) : 30;
      const up = upcoming(data.people, data.dates, today, days);
      const reach = reachOuts(data.people, today).slice(0, 8);
      const out = [`Folks has ${data.people.filter((p) => !p.archived).length} people.`];
      out.push(up.length
        ? `Coming up in the next ${days} days:\n${up.map((d) => `- ${d.person.name}: ${dateName(d)}${d.note ? ` (${d.note})` : ''}, ${dayLabel(d)}, ${whenLabel(d.days)}`).join('\n')}`
        : `No dates in the next ${days} days.`);
      if (reach.length) out.push(`Due a catch-up:\n${reach.map((r) => `- ${r.person.name}: ${r.person.last_talked ? `last talked ${gapLabel(r.since)} ago` : 'no catch-up logged'}`).join('\n')}`);
      return out.join('\n\n');
    },
  },
  {
    name: 'folks_add_note',
    title: 'Add a note about a person',
    description: 'Draft saving a note about someone already in Folks ("Mark is getting a puppy", "Grandma is allergic to shellfish"). The person must already be in Folks. kind is told (default: something they told you), likes, dislikes, size, allergy or address.',
    write: true,
    inputSchema: {
      type: 'object',
      properties: {
        person: { type: 'string', maxLength: 120, description: 'Their name, as in Folks.' },
        note: { type: 'string', maxLength: 2000 },
        kind: { type: 'string', enum: NOTE_KINDS, default: 'told' },
      },
      required: ['person', 'note'],
    },
    async prepare(ctx, a) {
      const body = clip(a.note, 2000);
      if (!body) return { error: 'Say what to note.' };
      const kind = a.kind ?? 'told';
      if (!NOTE_KINDS.includes(kind)) return { error: `kind is one of ${NOTE_KINDS.join(', ')}.` };
      const f = findPerson((await load(ctx)).people, a.person);
      if (f.error) return f;
      return {
        plan: { kind: 'folks-note', person_id: f.person.id, what: 'note', fields: { kind, body }, done: `Saved a note about ${f.person.name}.` },
        summary: `Add a note about ${f.person.name} (${kind}): "${body}"`,
        warnings: [],
      };
    },
  },
  {
    name: 'folks_add_gift_idea',
    title: 'Add a gift idea for a person',
    description: 'Draft saving a gift idea for someone already in Folks. It is kept secret (only the caller sees it). Optional link and price.',
    write: true,
    inputSchema: {
      type: 'object',
      properties: {
        person: { type: 'string', maxLength: 120, description: 'Their name, as in Folks.' },
        idea: { type: 'string', maxLength: 200 },
        link: { type: 'string', maxLength: 500 },
        price: { type: 'number', minimum: 0 },
      },
      required: ['person', 'idea'],
    },
    async prepare(ctx, a) {
      const title = clip(a.idea, 200);
      if (!title) return { error: 'Say what the gift idea is.' };
      const f = findPerson((await load(ctx)).people, a.person);
      if (f.error) return f;
      const fields = { title, link: clip(a.link, 500), price: typeof a.price === 'number' ? a.price : null };
      return {
        plan: { kind: 'folks-gift', person_id: f.person.id, what: 'gift', fields, done: `Saved a gift idea for ${f.person.name}.` },
        summary: `Add a gift idea for ${f.person.name}: "${title}"${fields.price !== null ? ` ($${fields.price})` : ''}`,
        warnings: [],
      };
    },
  },
];

/** Save a confirmed Folks draft, as the person (their own row security applies). */
export async function commitFolks(ctx, p) {
  if (!p?.person_id || !['note', 'gift'].includes(p.what)) throw new Error('That draft asks for something Hive does not do in Folks');
  await create(ctx, { what: p.what, person_id: p.person_id, ...p.fields });
  return p.done;
}
