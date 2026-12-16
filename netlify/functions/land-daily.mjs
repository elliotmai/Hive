/*
 * Every morning (7:15 AM Central): a Land look for listings for everyone with a
 * watched wish list who hasn't looked in the last 20 hours (land.due_people).
 */
import { contextFor } from '../lib/actions/index.mjs';
import { actorDb, personById } from '../lib/actions/person.mjs';
import { duePeople, kickScan, startScan } from '../lib/hiveLandFind.mjs';

export const config = { schedule: '15 13 * * *' };

export default async () => {
  let due;
  try { due = await duePeople(actorDb()); } catch (e) { console.error('[land-daily]', e.message); return new Response(null, { status: 502 }); }
  let missed = 0;
  for (const uid of due) {
    try {
      const scan = await startScan(contextFor(await personById(uid)));
      if (scan && !(await kickScan(uid, scan))) missed += 1;
    } catch (e) { missed += 1; console.error('[land-daily] one person failed:', e.message); }
  }
  if (missed) console.error(`[land-daily] ${missed} of ${due.length} looks did not start`);
  return new Response(null, { status: missed ? 502 : 202 });
};
