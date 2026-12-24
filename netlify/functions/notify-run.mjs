/*
 * Every two minutes: app events become phone notifications, held ones that
 * are due go out (the 9 AM batch, quiet hours ending), and just before the
 * batch the morning checks run (LearnLeaf due dates, pool freeze warning).
 * The work is in netlify/lib/notifyRun.mjs; who gets what in
 * netlify/lib/notifyCenter.mjs.
 *
 * Needs the migration supabase/migrations/20261202020000_notify_center.sql;
 * until it is applied each step fails quietly and nothing is sent.
 */
import { runAll } from '../lib/notifyRun.mjs';
import { topicSecret } from '../lib/notify.mjs';
import { admin } from '../lib/household.mjs';

export const config = { schedule: '*/2 * * * *' };

export default async () => {
  if (!topicSecret() || !admin()) return new Response(null, { status: 204 });
  const out = await runAll(new Date());
  const said = Object.entries(out).map(([k, v]) => `${k} ${JSON.stringify(v)}`).join(', ');
  if (out.events?.events || out.due?.due || out.learnleaf || out.freeze || out.taskReminders?.tasks || out.taskReminders?.projects) console.log('[notify-run]', said);
  return new Response(null, { status: 204 });
};
