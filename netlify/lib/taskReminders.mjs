/*
 * Task and project reminders: a phone note at the time someone picked on a
 * task (remind_at) or on a whole project. Runs inside notify-run every two
 * minutes; core.tasks_take_reminders marks each one as it takes it, so it
 * rings once. Time-picked reminders are sent at priority 4 on purpose: the
 * person chose that moment ("drop the faucets before bed"), so quiet hours
 * must not hold it back. The note says the task (or project) and nothing else
 * from its notes. Who hears it: a private task, its owner; a household task,
 * the person it is assigned to, or everyone when nobody has it yet; a
 * household project, everyone; a private project, its owner.
 * Switch off per person in Hive Account > Phone notifications ("Tasks").
 */
import { notify } from './notify.mjs';
import { rpc } from './notifyCenter.mjs';
import { env } from './shared.mjs';

const hiveUrl = () => env('URL', 'https://hive.flyingdoublemranch.com').replace(/\/$/, '');

export function taskNote(t, hive = hiveUrl()) {
  return { title: 'Reminder', message: t.project ? `${t.title} (${t.project})` : t.title, click: `${hive}/#hivetasks`, tags: ['alarm_clock'], priority: 4, app: 'tasks' };
}

export function projectNote(p, hive = hiveUrl()) {
  const n = Number(p.open) || 0;
  return { title: 'Project reminder', message: `${p.name}: ${n === 0 ? 'nothing open' : n === 1 ? '1 task open' : `${n} tasks open`}`, click: `${hive}/#hivetasks`, tags: ['alarm_clock'], priority: 4, app: 'tasks' };
}

/** Who a reminder goes to, as notify() wants it. */
export function recipient(r) {
  if (r.household_id && !r.assignee_id) return { household: r.household_id };
  return { user: r.assignee_id || r.user_id };
}

export async function runTaskReminders({ take = () => rpc('tasks_take_reminders', { max_: 100 }), send = notify, hive = hiveUrl() } = {}) {
  const got = (await take()) || { tasks: [], projects: [] };
  let sent = 0;
  const go = async (r, note) => {
    if (r.late) return;
    try {
      const out = await send(recipient(r), note);
      sent += (out?.queued || 0) + (out?.sent || 0);
    } catch (e) { console.warn('[notify-run] task reminder failed:', e.message); }
  };
  for (const t of got.tasks || []) await go(t, taskNote(t, hive));
  for (const p of got.projects || []) await go(p, projectNote(p, hive));
  return { tasks: (got.tasks || []).length, projects: (got.projects || []).length, sent };
}
