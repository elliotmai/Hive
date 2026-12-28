/*
 * Every ten minutes: each person with Wander calendar sync set up is brought
 * in line, so trip changes (their own or a trip-mate's) reach Google Calendar
 * with Wander closed. See netlify/lib/wanderCalendar.mjs.
 */
import { contextFor } from '../lib/actions/index.mjs';
import { actorDb, personById } from '../lib/actions/person.mjs';
import { denFor } from '../lib/finances.mjs';
import { calendarPeople, runFor } from '../lib/wanderCalendar.mjs';

export const config = { schedule: '*/10 * * * *' };

export default async () => {
  let people;
  try { people = await calendarPeople(actorDb()); } catch (e) { console.error('[wander-calendar-sync]', e.message); return new Response(null, { status: 502 }); }
  let failed = 0;
  for (const uid of people) {
    try {
      const ctx = contextFor(await personById(uid));
      const s = await runFor(ctx, { den: denFor(ctx) });
      if (s.failed) console.warn('[wander-calendar-sync]', uid, s.problem);
    } catch (e) { failed += 1; console.error('[wander-calendar-sync] one person failed:', e.message); }
  }
  return new Response(null, { status: failed ? 502 : 202 });
};
