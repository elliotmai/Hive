import { colorOf } from '../calendarModel.js';

/*
 * Events of one day as the daylight scene wants them (layout.test.js): minutes
 * after midnight, the lane of their account (0 is the outer ring), and, when
 * two events in one lane overlap, a sub-lane so neither hides the other.
 */

export const MAX_LANES = 4;

/** `accountIds` is the order of accounts on the ring; events past the last lane share it. */
export function dialEvents(events, day, accountIds) {
  const d0 = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime(), d1 = d0 + 864e5;
  const out = [];
  for (const e of events) {
    const lane = Math.min(MAX_LANES - 1, Math.max(0, accountIds.indexOf(e.accountId)));
    if (e.allDay) { out.push({ id: e.key, allDay: true, lane, color: colorOf(e.color), title: e.title, ref: e }); continue; }
    const a = new Date(e.start).getTime(), b = new Date(e.end).getTime();
    if (!(b > d0 && a < d1)) continue;
    const s = Math.max(0, Math.round((a - d0) / 60000)), f = Math.min(1440, Math.round((b - d0) / 60000));
    out.push({ id: e.key, s, e: Math.max(s + 15, f), lane, sub: 0, cnt: 1, color: colorOf(e.color), title: e.title, ref: e });
  }
  for (let lane = 0; lane < MAX_LANES; lane++) {
    const es = out.filter((e) => !e.allDay && e.lane === lane).sort((x, y) => x.s - y.s || x.e - y.e), ends = [];
    for (const e of es) {
      let i = ends.findIndex((end) => end <= e.s);
      if (i < 0) { i = ends.length; ends.push(0); }
      ends[i] = e.e; e.sub = i;
    }
    for (const e of es) e.cnt = Math.max(1, ends.length);
  }
  return out;
}
