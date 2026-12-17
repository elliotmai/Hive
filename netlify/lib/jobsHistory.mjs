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
const PER_RUN = 60;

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

const GENERALIZE = `Rewrite each work-log line as one resume-ready bullet. Remove every project, program, system, product, customer, coworker and repository name, every ticket key, merge request number, commit hash, file path and internal row count. Keep the action, the kind of work, the stack, and a metric only if it is a plain performance ratio or percentage. If a line cannot be made generic without its names, answer SKIP for it. Reply with exactly one output line per input line, in order: the bullet, or SKIP.`;

/** Store the new lines. `claude` rewrites; anything still sensitive after the rewrite is dropped. Returns counts only. */
export async function takeHistory(ctx, md, profile, { claude }) {
  const items = parseLog(md);
  const have = new Set((await ctx.as((tx) => tx`select line_hash from jobs.work_history`)).map((r) => r.line_hash));
  const todo = items.filter((i) => !have.has(hashOf(i.text)));
  const fresh = todo.slice(0, PER_RUN); // a request is short: the hourly sync works through the rest
  let kept = 0, skipped = 0;
  for (let i = 0; i < fresh.length; i += 20) {
    const batch = fresh.slice(i, i + 20);
    const res = await claude.messages.create({ model: 'claude-haiku-5-5', max_tokens: 2000, system: GENERALIZE, messages: [{ role: 'user', content: batch.map((b) => b.text.replace(/\n/g, ' ')).join('\n') }] });
    const lines = String(res.content?.[0]?.text || '').split('\n').map((l) => l.replace(/^\s*[-*]\s*/, '').trim()).filter(Boolean);
    for (let j = 0; j < batch.length; j++) {
      const g = lines.length === batch.length ? lines[j] : 'SKIP';
      if (!g || /^skip$/i.test(g) || sensitiveHit(g, profile) || sensitiveHit(batch[j].text, { sensitive_terms: [] }) && /itar|cui|classified|proprietary/i.test(batch[j].text)) { skipped++; continue; }
      await ctx.as((tx) => tx`insert into jobs.work_history (bucket, line, line_hash) values (${batch[j].bucket}, ${g.slice(0, 600)}, ${hashOf(batch[j].text)}) on conflict do nothing`);
      kept++;
    }
  }
  return { seen: items.length, kept, skipped, already: items.length - todo.length, later: todo.length - fresh.length };
}

/** Generic lines for the resume pool, newest first, filtered once more against the never-mention list. */
export async function historyText(ctx, profile) {
  const rows = await ctx.as((tx) => tx`select bucket, line from jobs.work_history order by created_at desc limit 200`);
  const ok = rows.filter((r) => !sensitiveHit(r.line, profile));
  return ok.length ? `--- Work history (verified, generalized) ---\n${ok.map((r) => `- ${r.line}`).join('\n')}` : '';
}
