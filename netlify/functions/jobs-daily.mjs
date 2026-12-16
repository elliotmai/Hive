/*
 * Every morning (7:35 AM Central): a Job Search scan for everyone who turned
 * daily scanning on and hasn't scanned in the last 20 hours (jobs.due_people).
 * Each runs in its own background function.
 */
import { contextFor } from '../lib/actions/index.mjs';
import { actorDb, personById } from '../lib/actions/person.mjs';
import { duePeople, kickScan, startScan } from '../lib/jobs.mjs';

export const config = { schedule: '35 13 * * *' };

export default async () => {
  let due;
  try { due = await duePeople(actorDb()); } catch (e) { console.error('[jobs-daily]', e.message); return new Response(null, { status: 502 }); }
  let missed = 0;
  for (const uid of due) {
    try {
      const ctx = contextFor(await personById(uid));
      const scan = await startScan(ctx);
      if (scan && !(await kickScan(uid, scan))) missed += 1;
    } catch (e) { missed += 1; console.error('[jobs-daily] one person failed:', e.message); }
  }
  if (missed) console.error(`[jobs-daily] ${missed} of ${due.length} scans did not start`);
  return new Response(null, { status: missed ? 502 : 202 });
};
