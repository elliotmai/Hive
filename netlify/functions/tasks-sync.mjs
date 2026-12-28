/*
 * Every five minutes: each person's linked Google accounts with Tasks on are
 * synced, so a change made in Hive reaches Google (and one made in Google
 * reaches Hive) even when nobody opens Tasks, and a push that failed is tried
 * again. Google Tasks is the source of truth; see netlify/lib/hiveTasks.mjs.
 */
import { contextFor } from '../lib/actions/index.mjs';
import { actorDb, personById } from '../lib/actions/person.mjs';
import { denFor } from '../lib/finances.mjs';
import { livePeople } from '../lib/googleAccounts.mjs';
import { syncAll } from '../lib/hiveTasks.mjs';

export const config = { schedule: '*/5 * * * *' };

export default async () => {
  let people;
  try { people = await livePeople(actorDb()); } catch (e) { console.error('[tasks-sync]', e.message); return new Response(null, { status: 502 }); }
  let failed = 0;
  for (const uid of people) {
    try {
      const ctx = contextFor(await personById(uid));
      const problems = await syncAll(ctx, { den: denFor(ctx) });
      if (problems.length) console.warn('[tasks-sync]', uid, problems.map((p) => p.account).join(', '));
    } catch (e) { failed += 1; console.error('[tasks-sync] one person failed:', e.message); }
  }
  return new Response(null, { status: failed ? 502 : 202 });
};
