/** Night runs from `from` (an hour, 0-23) until 6 AM. */
export const MORNING = 6;
export function isNight(hour, from) {
  if (!Number.isInteger(from)) return false;
  if (from >= MORNING) return hour >= from || hour < MORNING;
  return hour >= from && hour < MORNING;
}
