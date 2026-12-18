/*
 * Claude's read for Insights: a plain take on what gets in people's way,
 * written from Insights' own counts (netlify/lib/usage.mjs insights()).
 *
 * Only aggregates go to Claude: app ids, screen names and data-track names
 * (already cleaned of ids, emails and numbers, and reduced to route shapes in
 * personal apps), kinds and counts. Never people's names, never what anyone
 * typed, never anything on screen. A question typed in the Ask bar goes too.
 *
 * Best-effort: no key, a slow answer or a refusal gives { reads: [] } and the
 * page shows the counts alone.
 *
 * Environment: ANTHROPIC_API_KEY.
 */
import Anthropic from '@anthropic-ai/sdk';

export const READ_MODEL = 'claude-haiku-5-5';
const TIMEOUT_MS = 20000;
const KINDS = new Set(['dead_tap', 'rage_tap', 'form', 'error', 'back', 'faded', 'slow', 'other']);

const SYSTEM = `You read usage counts for a household's own apps (a family's calendar, tasks, notes, farm, kitchen and trip apps) and say plainly what gets in people's way and what to change.
You only get counts: which screen, which named button, what kind of trouble (tapped and nothing happened, tapped again and again, left a form half done, hit an error, backed out within seconds, stopped being used, slow to open), how many times and by how many people.
Write for the app's owner, who builds these apps with Claude. Each read: a short title naming the thing (under 8 words), then one or two plain sentences on what the counts suggest and one concrete fix. Say "may" when the counts can't prove it. American spelling, sentence case, no jargon, no emoji, no exclamation marks.
Give at most 3 reads, the most useful first. Skip anything with too few counts to mean much. If a question is asked, answer it in the first read, from the counts only, and say so when the counts can't answer it.
Set "where" to the app id, screen and target from the counts the read is about, exactly as given (empty string when none), and "kind" to the trouble kind.`;

const SCHEMA = {
  type: 'object',
  properties: {
    reads: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          read: { type: 'string' },
          fix: { type: 'string' },
          kind: { type: 'string', enum: [...KINDS] },
          app: { type: 'string' },
          screen: { type: 'string' },
          target: { type: 'string' },
        },
        required: ['title', 'read', 'fix', 'kind', 'app', 'screen', 'target'],
        additionalProperties: false,
      },
    },
  },
  required: ['reads'],
  additionalProperties: false,
};

const line = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** The counts Claude gets: Insights' data with only the parts that describe trouble. */
export function countsFor(d, days) {
  if (!d || typeof d !== 'object') return null;
  const pick = (rows, f, n) => (Array.isArray(rows) ? rows.slice(0, n).map(f) : []);
  return {
    days,
    totals: { visits: d.totals?.sessions || 0, taps: d.totals?.taps || 0, people: d.totals?.people || 0 },
    trouble: pick(d.friction, (f) => ({ kind: f.kind, app: f.app, screen: f.screen, target: f.target, detail: f.detail, n: f.n, people: f.people }), 20),
    forms: pick(d.forms, (f) => ({ app: f.app, screen: f.screen, form: f.target, started: f.started, finished: f.submitted, left: f.abandoned }), 10),
    stopped_being_used: pick(d.faded, (f) => ({ app: f.app, screen: f.screen, target: f.target, taps_before: f.before }), 10),
    slow_to_open: pick(d.slow, (s) => ({ app: s.app, screen: s.screen, avg_ms: s.avg_ms, opens: s.n }), 8),
    most_used: pick(d.screens, (s) => ({ app: s.app, screen: s.screen, views: s.views }), 8),
  };
}

/** One read from Claude's answer, cleaned, or null. */
export function cleanRead(r) {
  if (!r || typeof r !== 'object') return null;
  const title = line(r.title, 80);
  const read = line(r.read, 500);
  if (!title || !read) return null;
  return {
    title, read, fix: line(r.fix, 300),
    kind: KINDS.has(r.kind) ? r.kind : 'other',
    app: /^[a-z0-9-]{1,32}$/.test(r.app || '') ? r.app : '',
    screen: line(r.screen, 80), target: line(r.target, 80),
  };
}

let shared;
const client = () => (shared ??= new Anthropic({ timeout: TIMEOUT_MS, maxRetries: 1 }));

/** Claude's reads of Insights data `d`, optionally answering `question`. Never throws. */
export async function readInsights(d, { days = 30, question = '', claude, model = READ_MODEL } = {}) {
  const counts = countsFor(d, days);
  if (!counts || (!counts.trouble.length && !counts.forms.length && !counts.stopped_being_used.length && !question)) return { reads: [] };
  if (!claude && !process.env.ANTHROPIC_API_KEY) return { reads: [], unavailable: true };
  const q = line(question, 300);
  try {
    const r = await (claude || client()).messages.create({
      model,
      max_tokens: 1200,
      system: SYSTEM,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      messages: [{ role: 'user', content: `${q ? `Question: ${q}\n\n` : ''}Counts for the last ${days} days:\n${JSON.stringify(counts)}` }],
    });
    if (r.stop_reason === 'refusal') return { reads: [] };
    const text = (r.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
    const parsed = JSON.parse(text);
    return { reads: (Array.isArray(parsed?.reads) ? parsed.reads : []).map(cleanRead).filter(Boolean).slice(0, 3) };
  } catch (e) {
    console.warn('[usage] read failed:', e.message);
    return { reads: [] };
  }
}
