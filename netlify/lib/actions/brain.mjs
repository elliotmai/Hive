/*
 * Hive Brain search for Ask Hive (never the Brain connector, which has its own
 * search tool): facts the household's chats and sessions recorded, read as the
 * person so private ones are only theirs. Stale or disputed facts are flagged
 * so the answer can say so.
 */
import { clip } from './util.mjs';

const day = (t) => new Date(t).toISOString().slice(0, 10);

export function factsText(rows) {
  if (!rows.length) return 'Nothing in Hive Brain matches.';
  return rows.map((r) => `- ${r.title}${r.status !== 'current' ? ` [${r.status.toUpperCase()}]` : ''} (${day(r.verified_at)}${r.who ? `, ${r.who}` : ''})${r.subject ? ` · ${r.subject}` : ''}\n  ${String(r.body).replace(/\s+/g, ' ').slice(0, 500)}${r.source_url ? `\n  source: ${r.source_url}` : ''}`).join('\n');
}

export const actions = [
  {
    name: 'brain_search',
    title: 'Search Hive Brain',
    description: "Search what Hive Brain knows: facts and decisions the household's chats and work sessions recorded (plans, app status, why something was chosen). Use it before answering about the household's apps, plans or past decisions. Each fact shows its date; one marked STALE or DISPUTED may be out of date, so say so.",
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', maxLength: 200, description: 'Words to look for.' },
        limit: { type: 'integer', minimum: 1, maximum: 15, default: 8 },
      },
      required: ['query'],
    },
    async run(ctx, a) {
      const q = clip(a.query, 200);
      if (!q) return { error: 'Say what to search for.' };
      const limit = Number.isInteger(a.limit) ? Math.min(Math.max(a.limit, 1), 15) : 8;
      const like = `%${q.replace(/[%_\\]/g, ' ')}%`;
      const rows = await ctx.as((tx) => tx`
        select k.title, k.body, k.subject, k.status, k.verified_at, k.source_url, p.display_name as who
        from brain.knowledge k left join core.profiles p on p.id = k.owner_id
        where k.status <> 'superseded'
          and (k.search @@ websearch_to_tsquery('english', ${q}) or k.title ilike ${like} or k.subject ilike ${like})
        order by (k.status = 'current') desc, k.verified_at desc limit ${limit}`);
      return factsText(rows);
    },
  },
];
