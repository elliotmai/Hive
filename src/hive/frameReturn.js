/*
 * Back from Google, Hive's address carries what the app must finish (Finances: ?finances=finish&fcode=…&fstate=…#finances).
 * The app lives in a frame at its own address, so Hive hands those on to the frame's address once, and clears them here.
 */
const KEYS = ['finances', 'why', 'fcode', 'fstate'];
let taken = null;

if (typeof location !== 'undefined') {
  const q = new URLSearchParams(location.search);
  if (q.get('finances')) {
    taken = new URLSearchParams();
    for (const k of KEYS) if (q.get(k)) taken.set(k, q.get(k));
    KEYS.forEach((k) => q.delete(k));
    const rest = q.toString();
    history.replaceState(history.state, '', `${location.pathname}${rest ? `?${rest}` : ''}${location.hash}`);
  }
}

/** The query to add to an app's first address ('' when there is nothing for it). Only Finances comes back this way. */
export const returnQuery = (id) => (id === 'finances' && taken ? `?${taken}` : '');
