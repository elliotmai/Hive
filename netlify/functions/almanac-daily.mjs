/*
 * Every night (11:30 PM Central, 05:30 UTC) and again mid-morning: refresh the
 * almanac (sunrise, sunset, moon, weather) for every place. Yesterday's
 * observations lock in; the forecast rows are rewritten with the newest forecast.
 */
import { PLACES, refreshPlace } from '../lib/almanac.mjs';

export const config = { schedule: '30 5,15 * * *' };

export default async () => {
  let failed = 0;
  for (const key of Object.keys(PLACES)) {
    try { console.log(`[almanac-daily] ${key}: ${await refreshPlace(key)} days`); } catch (e) { failed += 1; console.error('[almanac-daily]', key, e.message); }
  }
  return new Response(null, { status: failed ? 502 : 202 });
};
