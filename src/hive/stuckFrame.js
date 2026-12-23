/*
 * A framed app in its own repo (catalog `session: true`) speaks to Hive as soon as it starts: it asks for the sign-in.
 * Silence after the page has been given plenty of time means it never started (a blocked or failed load): Hive says so and
 * offers a way out. A slow but healthy load answers before the limit, or later, and the notice goes away by itself.
 */
export const STUCK_AFTER_MS = 15000;

/** Whether to show the notice: an app that talks to Hive, shown on screen, not heard from since it was opened, past the limit. */
export function isStuck({ talks, visible, heard, openedAt, now }) {
  return Boolean(talks && visible && !heard && now - openedAt >= STUCK_AFTER_MS);
}
