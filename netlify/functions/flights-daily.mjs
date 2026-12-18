/*
 * Every morning (7:30 AM Central): a Flight Watch look for everyone with a
 * watch switched on who hasn't looked in the last 20 hours (flights.due_people).
 */
import { contextFor } from '../lib/actions/index.mjs';
import { actorDb, personById } from '../lib/actions/person.mjs';
import { duePeople, kickScan, startScan } from '../lib/hiveFlightsFind.mjs';

export const config = { schedule: '30 13 * * *' };

export default async () => {
  let due;
  try { due = await duePeople(actorDb()); } catch (e) { console.error('[flights-daily]', e.message); return new Response(null, { status: 502 }); }
  let missed = 0;
  for (const uid of due) {
    try {
      const scan = await startScan(contextFor(await personById(uid)));
      if (scan && !(await kickScan(uid, scan))) missed += 1;
    } catch (e) { missed += 1; console.error('[flights-daily] one person failed:', e.message); }
  }
  if (missed) console.error(`[flights-daily] ${missed} of ${due.length} looks did not start`);
  return new Response(null, { status: missed ? 502 : 202 });
};
