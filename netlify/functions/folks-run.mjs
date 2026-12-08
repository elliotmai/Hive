/*
 * Mornings: first each person's calendar birthdays are synced into Folks
 * (netlify/lib/folksBirthdays.mjs), then the Folks reminders. For everyone with people kept, a heads-up
 * 7 days and 1 day before a date, and on Mondays one gentle "who to reach out
 * to" note (src/hive/folksModel.js pingsFor). Each is claimed first
 * (folks.pings), so a repeated run never sends twice. Quiet hours and the
 * person's own Folks switch are the notification center's job (notify.mjs).
 * Branch deploys don't run schedules, so this only fires on production.
 */
import { contextFor } from '../lib/actions/index.mjs';
import { actorDb, personById } from '../lib/actions/person.mjs';
import { claimPing, load } from '../lib/hiveFolks.mjs';
import { syncBirthdays } from '../lib/folksBirthdays.mjs';
import { notify } from '../lib/notify.mjs';
import { env } from '../lib/shared.mjs';
import { pingsFor, todayIn } from '../../src/hive/folksModel.js';

export const config = { schedule: '0 14 * * *' };

export default async () => {
  let people;
  try { people = (await actorDb()`select folks.due_people() as uid`).map((r) => r.uid); } catch (e) { console.error('[folks-run]', e.message); return new Response(null, { status: 502 }); }
  const hive = env('URL', 'https://hive.flyingdoublemranch.com').replace(/\/$/, '');
  let sent = 0, failed = 0;
  for (const uid of people) {
    try {
      const ctx = contextFor(await personById(uid));
      const today = todayIn(ctx.tz);
      // Birthdays on their calendars first, so a new one gets its heads-up. Never blocks the reminders.
      await syncBirthdays(ctx, { load, today }).catch((e) => console.error('[folks-run] birthday sync:', e.message));
      for (const p of pingsFor(await load(ctx), today)) {
        if (!(await claimPing(ctx, p.key))) continue;
        await notify({ user: uid }, { title: p.title, message: p.message, click: `${hive}/#folks`, tags: ['gift'], app: 'folks' });
        sent += 1;
      }
    } catch (e) { failed += 1; console.error('[folks-run] one person failed:', e.message); }
  }
  console.log(`[folks-run] ${sent} sent, ${failed} people failed, ${people.length} checked`);
  return new Response(null, { status: failed ? 502 : 202 });
};
