import { DAY, startOf } from '../lib/dates.js';
import { layoutDay } from './calendarModel.js';

/*
 * The Calendar's 24-hour dial, as plain numbers (calendarDial.test.js).
 * Midnight is at the top and the day runs clockwise: 6 AM on the right,
 * noon at the bottom, 6 PM on the left. An event is an arc on the ring;
 * events that overlap move to inner lanes so none hides another.
 */

/** Lanes on the ring before overlapping events stop getting their own. */
export const LANES = 3;

/** Degrees clockwise from the top for a minute of the day (0 to 1440). */
export const angleOf = (min) => (min / 1440) * 360;

/** The minute of the day for a point at (x, y) around a center (cx, cy). */
export function minuteAt(x, y, cx, cy) {
  const deg = (Math.atan2(x - cx, cy - y) * 180) / Math.PI;
  return Math.round((((deg + 360) % 360) / 360) * 1440) % 1440;
}

/** The (x, y) of an angle in degrees on a circle of radius r. */
export function polar(cx, cy, r, deg) {
  const a = ((deg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}

const f = (n) => Math.round(n * 10) / 10;

/** An SVG path for a ring segment between radii r0 < r1, from a0 to a1 degrees. */
export function arcPath(cx, cy, r0, r1, a0, a1) {
  const sweep = Math.min(359.9, Math.max(0.5, a1 - a0));
  const b = a0 + sweep;
  const big = sweep > 180 ? 1 : 0;
  const [x0, y0] = polar(cx, cy, r1, a0);
  const [x1, y1] = polar(cx, cy, r1, b);
  const [x2, y2] = polar(cx, cy, r0, b);
  const [x3, y3] = polar(cx, cy, r0, a0);
  return `M${f(x0)} ${f(y0)}A${r1} ${r1} 0 ${big} 1 ${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}A${r0} ${r0} 0 ${big} 0 ${f(x3)} ${f(y3)}Z`;
}

/**
 * The timed events of `day` as arcs: start and end angle, and a lane (0 is
 * the outer ring). Events past the last lane share it, marked `crowded`.
 */
export function dialArcs(events, day) {
  return layoutDay(events, day).map((it) => ({
    event: it.event,
    start: it.top,
    end: it.top + it.height,
    a0: angleOf(it.top),
    a1: angleOf(it.top + it.height),
    lane: Math.min(it.col, LANES - 1),
    crowded: it.col >= LANES,
  }));
}

/** "1 h 20 m", "45 m", "2 h". */
export function untilLabel(ms) {
  const m = Math.max(0, Math.round(ms / 6e4));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (!h) return `${r} m`;
  return r ? `${h} h ${r} m` : `${h} h`;
}

/**
 * What the middle of the dial says for `day` at `now`:
 *  - today, during an event: { kind: 'now', event }
 *  - today, before the next one: { kind: 'next', event, in: '1 h 20 m' }
 *  - today, nothing left: { kind: 'done', count }
 *  - another day: { kind: 'day', event (the first timed one), count }
 * `count` is how many events (all-day too) the day has.
 */
export function centerOf(events, day, now = new Date()) {
  const d0 = startOf(day).getTime();
  const d1 = d0 + DAY;
  const onDay = events.filter((e) => {
    const s = new Date(e.allDay ? `${e.start}T00:00` : e.start).getTime();
    const f2 = new Date(e.allDay ? `${e.end}T00:00` : e.end).getTime();
    return s < d1 && f2 > d0;
  });
  const timed = onDay.filter((e) => !e.allDay).sort((a, b) => a.start.localeCompare(b.start));
  const count = onDay.length;
  const t = now.getTime();
  if (t < d0 || t >= d1) return { kind: 'day', event: timed[0] || null, count };
  const current = timed.find((e) => new Date(e.start).getTime() <= t && new Date(e.end).getTime() > t);
  if (current) return { kind: 'now', event: current, count };
  const next = timed.find((e) => new Date(e.start).getTime() > t);
  if (next) return { kind: 'next', event: next, in: untilLabel(new Date(next.start).getTime() - t), count };
  return { kind: 'done', event: null, count };
}

/**
 * About when the sun rises and sets on `day`, in minutes after local
 * midnight (NOAA's simple equation). Good to a few minutes, which is all the
 * dial's daylight band needs. Returns null where the sun does not rise or set.
 */
export function daylight(day, lat, lon) {
  const d = startOf(day);
  const n = Math.round((d - new Date(d.getFullYear(), 0, 0)) / DAY);
  const g = ((2 * Math.PI) / 365) * (n - 1);
  const eqt = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const rad = (lat * Math.PI) / 180;
  const cosH = Math.cos((90.833 * Math.PI) / 180) / (Math.cos(rad) * Math.cos(decl)) - Math.tan(rad) * Math.tan(decl);
  if (cosH > 1 || cosH < -1) return null;
  const ha = (Math.acos(cosH) * 180) / Math.PI;
  const offset = -d.getTimezoneOffset(); // minutes east of UTC
  const noon = 720 - 4 * lon - eqt + offset;
  return { rise: Math.round(noon - 4 * ha), set: Math.round(noon + 4 * ha) };
}
