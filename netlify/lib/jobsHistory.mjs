/*
 * Work history sync. The person's own accomplishments log (an Obsidian note,
 * newest first, "- [project] verb what - impact - stack - evidence: ...") is
 * sent by a script on their PC with a sync key (hash in JOBS_SYNC_KEY_HASH).
 * Each new bullet is rewritten generically by Claude (no project, system,
 * people, ticket or commit names), checked by sensitiveHit(), and only that
 * generic line is stored. The original is never kept, only its hash.
 */
import { createHash } from 'node:crypto';
import { sensitiveHit } from './jobs.mjs';

const MAX_LINES = 600;
const PER_RUN = 20; // one Claude call and 20 inserts fit well inside a function's 30 seconds

/** Bullet lines of the accomplishments log, with the date heading each sits under. Skips cautions, gaps and attribution sections. */
export function parseLog(md) {
  const out = [];
  let bucket = '', skipLevel = 0;
  for (const raw of String(md || '').replace(/^---[\s\S]*?\n---\n/, '').split('\n')) {
    const h = /^(#{1,6})\s+(.*)$/.exec(raw);
    if (h) {
      const level = h[1].length;
      if (skipLevel && level <= skipLevel) skipLevel = 0;
      if (!skipLevel && /caution|gap|attribution/i.test(h[2])) skipLevel = level;
      bucket = h[2].trim().slice(0, 60);
      continue;
    }
    if (skipLevel) continue;
    const b = /^\s*[-*]\s+(.*\S)\s*$/.exec(raw);
    const row = /^\s*\|(.+)\|\s*$/.exec(raw);
    const text = b ? b[1] : row && !/^[\s|:-]+$/.test(raw) && row[1].split('|').length >= 3 ? row[1].split('|').map((c) => c.trim()).filter(Boolean).join(' - ') : '';
    if (text && !/\(unconfirmed\)\s*$/i.test(text)) out.push({ bucket, text: text.slice(0, 1000) });
  }
  return out.slice(0, MAX_LINES);
}

const hashOf = (t) => createHash('sha256').update(t.trim()).digest('hex');

const GENERALIZE = `Rewrite each work-log line as one resume-ready bullet. Replace every project, program, system, product, customer, coworker and repository name with a short generic description of what it is ("an enterprise report-archive platform", "a data-lineage tool", "a teammate"). Drop ticket keys, merge request numbers, commit hashes, file paths and internal row counts. Keep the action, the kind of work, the technologies, and a metric only if it is a plain performance ratio or percentage. Do not refuse because a line mentions names: generalize them. Answer SKIP for a line only if it is about something classified, export-controlled or a security incident, or has no accomplishment in it. Reply with exactly one output line per input line, in order: the bullet, or SKIP.`;

/** Store the new lines. `claude` rewrites; anything still sensitive after the rewrite is dropped. Returns counts only. */
export async function takeHistory(ctx, md, profile, { claude }) {
  const items = parseLog(md);
  const have = new Set((await ctx.as((tx) => tx`select line_hash from jobs.work_history`)).map((r) => r.line_hash));
  const todo = items.filter((i) => !have.has(hashOf(i.text)));
  const fresh = todo.slice(0, PER_RUN); // a request is short: the hourly sync works through the rest
  let kept = 0, skipped = 0;
  const why = { none: 0, skip: 0, sensitive: 0 };
  for (let i = 0; i < fresh.length; i += 20) {
    const batch = fresh.slice(i, i + 20);
    const res = await claude.messages.create({ model: 'claude-haiku-5-5', max_tokens: 3000, system: `${GENERALIZE} Each input line starts with its number; start each answer line with the same number and a period.`, messages: [{ role: 'user', content: batch.map((b, n) => `${n + 1}. ${b.text.replace(/\n/g, ' ')}`).join('\n') }] });
    const got = {};
    for (const l of (res.content || []).filter((c) => c.type === 'text' || (!c.type && c.text)).map((c) => c.text).join('\n').split('\n')) { const m = /^\s*(\d+)[.)]\s*(.*\S)\s*$/.exec(l); if (m) got[Number(m[1])] = m[2].replace(/^[-*]\s*/, ''); }
    for (let j = 0; j < batch.length; j++) {
      const g = got[j + 1];
      const hit = g && !/^skip\b/i.test(g) ? sensitiveHit(g, profile) : null;
      const bad = !g || /^skip\b/i.test(g) || !!hit;
      if (!g) why.none += 1; else if (/^skip\b/i.test(g)) why.skip += 1; else if (hit) { why.sensitive += 1; why[`hit:${String(hit).slice(0, 12)}`] = (why[`hit:${String(hit).slice(0, 12)}`] || 0) + 1; }
      // A skipped line is remembered by its hash (empty text), so the next run moves on to new lines.
      await ctx.as((tx) => tx`insert into jobs.work_history (bucket, line, line_hash, skipped) values (${batch[j].bucket}, ${bad ? '' : g.slice(0, 600)}, ${hashOf(batch[j].text)}, ${bad}) on conflict do nothing`);
      if (bad) skipped++; else kept++;
    }
  }
  console.log(`[history] ${kept} kept, ${skipped} skipped of ${fresh.length}`, JSON.stringify(why));
  return { seen: items.length, kept, skipped, already: items.length - todo.length, later: todo.length - fresh.length };
}

/** Generic lines for the resume pool, newest first, filtered once more against the never-mention list. */
export async function historyText(ctx, profile) {
  const rows = await ctx.as((tx) => tx`select bucket, line from jobs.work_history where not skipped order by created_at desc limit 200`);
  const ok = rows.filter((r) => !sensitiveHit(r.line, profile));
  return ok.length ? `--- Work history (verified, generalized) ---\n${ok.map((r) => `- ${r.line}`).join('\n')}` : '';
}
