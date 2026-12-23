/*
 * What Ask Hive remembers about the person ("Mom is Linda", "we prefer aisle
 * seats"): short facts in brain.ask_facts, shown to the person in Ask and
 * deletable there. Claude saves one only when the person says to (or agrees
 * to), and like every write it is only drafted until they confirm.
 */
import { clip } from './util.mjs';

export const MAX_FACTS = 60;

/** The caller's facts, oldest first: [{ id, fact }]. */
export const listFacts = (ctx) => ctx.as((tx) => tx`select id, fact from brain.ask_facts order by created_at`);

const norm = (s) => s.toLowerCase().replace(/\s+/g, ' ').trim();

export const actions = [
  {
    name: 'ask_facts',
    title: 'What Hive remembers about you',
    description: "The short facts the caller asked Hive to remember (names, preferences). Already in your instructions each turn; call only to get ids for ask_forget.",
    inputSchema: { type: 'object', properties: {} },
    async run(ctx) {
      const rows = await listFacts(ctx);
      return rows.length ? rows.map((r) => `- ${r.fact} · id ${r.id}`).join('\n') : 'Nothing saved yet.';
    },
  },
  {
    name: 'ask_remember',
    title: 'Remember a fact',
    description: 'Draft saving one short fact about the person or their household for next time ("Mom is Linda", "we prefer aisle seats"). Only when they ask you to remember it or agree to your offer. Never secrets, passwords, card or booking numbers, or health details.',
    write: true,
    inputSchema: { type: 'object', properties: { fact: { type: 'string', maxLength: 300, description: 'One plain sentence.' } }, required: ['fact'] },
    async prepare(ctx, a) {
      const fact = clip(a.fact, 300).replace(/\s+/g, ' ');
      if (!fact) return { error: 'Give the fact in a sentence.' };
      const rows = await listFacts(ctx);
      if (rows.some((r) => norm(r.fact) === norm(fact))) return { error: 'Hive already remembers that.' };
      if (rows.length >= MAX_FACTS) return { error: `Hive already remembers ${MAX_FACTS} things. Forget one first.` };
      return { plan: { kind: 'ask-fact', what: 'add', fact, done: `I'll remember: ${fact}` }, summary: `Remember: ${fact}`, warnings: [] };
    },
  },
  {
    name: 'ask_forget',
    title: 'Forget a fact',
    description: 'Draft forgetting one remembered fact, by id (from ask_facts) or by words in it.',
    write: true,
    inputSchema: { type: 'object', properties: { id: { type: 'string' }, about: { type: 'string', maxLength: 300 } } },
    async prepare(ctx, a) {
      const rows = await listFacts(ctx);
      const q = clip(a.about, 300).toLowerCase();
      const hits = a.id ? rows.filter((r) => r.id === a.id) : q ? rows.filter((r) => r.fact.toLowerCase().includes(q)) : [];
      if (hits.length !== 1) return { error: hits.length ? `More than one fact matches: ${hits.map((r) => `"${r.fact}" (id ${r.id})`).join(', ')}. Use the id.` : 'No remembered fact matches.' };
      return { plan: { kind: 'ask-fact', what: 'delete', id: hits[0].id, done: `Forgot: ${hits[0].fact}` }, summary: `Forget: ${hits[0].fact}`, warnings: [] };
    },
  },
];

/** Save a confirmed fact draft, as the person. */
export async function commitFacts(ctx, p) {
  if (p.what === 'add') await ctx.as((tx) => tx`insert into brain.ask_facts (fact) values (${p.fact})`);
  else if (p.what === 'delete') await ctx.as((tx) => tx`delete from brain.ask_facts where id = ${p.id}`);
  else throw new Error('That draft asks for something Hive does not do with facts');
  return p.done;
}
