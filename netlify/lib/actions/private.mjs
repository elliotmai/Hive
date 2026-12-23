/*
 * Tools only Ask Hive in the app may use, never the Brain connector (so a
 * claude.ai chat cannot read them): the person's money and job search. Both
 * are read-only. Finances shows what a scan of the person's own mail found
 * (nothing is read from mail here); Jobs shows the pipeline. Claude may write
 * a follow-up or an answer from them, but nothing here changes anything.
 */
import { groupFindings, money, monthly, sumIdeas } from '../../../src/hive/financesModel.js';
import { latest } from '../finances.mjs';
import { clip } from './util.mjs';

const CAP = 40;

export const actions = [
  {
    name: 'finance_findings',
    title: 'Subscriptions and ways to pay less',
    description: "What the person's last Finances scan found: charges that repeat (merchant, amount, how often, per month, last charged) and ways to save, minus anything they hid or marked canceled. Read-only. Say plainly that it is from the last scan and give its date.",
    inputSchema: { type: 'object', properties: { include_stopped: { type: 'boolean', default: false } } },
    async run(ctx, a) {
      const { done, marks } = await latest(ctx);
      if (!done) return 'No Finances scan yet. The person can run one in Finances.';
      const g = groupFindings(done.result, marks);
      const rows = [...g.active].sort((x, y) => monthly(y) - monthly(x)).slice(0, CAP);
      const total = g.active.reduce((n, r) => n + monthly(r), 0);
      const line = (r) => `- ${clip(r.merchant, 80)}: ${r.amount == null ? 'amount unknown' : money(r.amount, r.currency)} ${r.cadence || ''}${monthly(r) ? ` (about ${money(monthly(r))} a month)` : ''}${r.last_charged ? `, last charged ${r.last_charged}` : ''}${r.stillCharging ? ', marked canceled but charged again' : ''}`;
      return [
        `Last scan: ${String(done.finished_at || done.started_at).slice(0, 10)}, ${done.emails_read ?? '?'} emails read.`,
        `Charging now (about ${money(total)} a month):`,
        ...rows.map(line),
        ...(a.include_stopped && g.stopped.length ? ['Stopped:', ...g.stopped.slice(0, CAP).map(line)] : []),
        g.ideas.length ? `Ways to pay less (about ${money(sumIdeas(g.ideas))} a month if all done):` : 'No savings ideas.',
        ...g.ideas.slice(0, CAP).map((i) => `- ${clip(i.title || i.merchant || i.key, 120)}${i.monthly_savings != null ? `: save about ${money(i.monthly_savings)} a month` : ''}${i.detail ? `. ${clip(i.detail, 200)}` : ''}`),
      ].join('\n');
    },
  },
  {
    name: 'jobs_pipeline',
    title: 'Job applications and best matches',
    description: "The person's job search: applications with stage, date applied, last news and the latest note, and the best open matches (score, company, title, where). Read-only. Use it to summarize, to say what needs a follow-up, or to draft a follow-up message in your reply (it is not saved anywhere).",
    inputSchema: { type: 'object', properties: { stage: { type: 'string', description: 'Only this stage: preparing, ready, applied, received, screening, interview, offer, accepted, rejected, withdrawn.' } } },
    async run(ctx, a) {
      const stage = clip(a.stage, 20);
      const { apps, matches } = await ctx.as(async (tx) => ({
        apps: await tx`select a.company, a.title, a.status, a.applied_on, a.updated_at::date as updated,
            (select e.note from jobs.events e where e.application_id = a.id and e.note is not null order by e.happened_on desc, e.created_at desc limit 1) as note
          from jobs.applications a where (${stage} = '' or a.status = ${stage}) order by a.updated_at desc limit ${CAP}`,
        matches: await tx`select title, company, location, score, salary_text from jobs.listings where status = 'new' order by score desc nulls last, found_at desc limit 10`,
      }));
      return [
        apps.length ? 'Applications, newest news first:' : 'No applications yet.',
        ...apps.map((r) => `- ${clip(r.company, 60)}, ${clip(r.title, 80)}: ${r.status}${r.applied_on ? `, applied ${String(r.applied_on).slice(0, 10)}` : ''}, last news ${String(r.updated).slice(0, 10)}${r.note ? `. Note: ${clip(r.note, 160)}` : ''}`),
        ...(matches.length ? ['Best new matches:', ...matches.map((m) => `- ${m.score ?? '?'}: ${clip(m.company, 60)}, ${clip(m.title, 80)}${m.location ? `, ${clip(m.location, 60)}` : ''}${m.salary_text ? `, ${clip(m.salary_text, 40)}` : ''}`)] : []),
      ].join('\n');
    },
  },
];
