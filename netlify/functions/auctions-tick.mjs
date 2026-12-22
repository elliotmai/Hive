/*
 * Every 15 minutes: an Auction Watch look for everyone with a watch on who hasn't looked in the last
 * 14 minutes (auctions.due_people). Scheduled functions run on the production deploy only, so dev and
 * sandbox look only when someone presses "Look now".
 */
import { contextFor } from '../lib/actions/index.mjs';
import { actorDb, personById } from '../lib/actions/person.mjs';
import { duePeople, kickScan, startScan } from '../lib/hiveAuctionsFind.mjs';

export const config = { schedule: '*/15 * * * *' };

export default async () => {
  let due;
  try { due = await duePeople(actorDb()); } catch (e) { console.error('[auctions-tick]', e.message); return new Response(null, { status: 502 }); }
  let missed = 0;
  for (const uid of due) {
    try {
      const scan = await startScan(contextFor(await personById(uid)));
      if (scan && !(await kickScan(uid, scan))) missed += 1;
    } catch (e) { missed += 1; console.error('[auctions-tick] one person failed:', e.message); }
  }
  if (missed) console.error(`[auctions-tick] ${missed} of ${due.length} looks did not start`);
  return new Response(null, { status: missed ? 502 : 202 });
};
