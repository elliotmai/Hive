import { supabase } from '../account';

/*
 * The saved days (public.almanac_days, filled nightly by
 * netlify/functions/almanac-daily.mjs): weather, and what to say about it.
 * Sun and moon never need the table; the scene computes them.
 */

const FALLBACK = { name: 'Grapevine, TX', lat: 32.93, lon: -97.08 };
const DB_PLACE = 'grapevine-tx'; // the one place saved so far

/** Where the sky is drawn: the home Hive learned (hive.home), else Grapevine; this device's time zone. */
export function homePlace() {
  let h = null;
  try { h = JSON.parse(localStorage.getItem('hive.home')); } catch { /* none */ }
  const ok = Number.isFinite(h?.lat) && Number.isFinite(h?.lon);
  const jan = new Date(2026, 0, 1).getTimezoneOffset(), jul = new Date(2026, 6, 1).getTimezoneOffset();
  const near = ok ? Math.abs(h.lat - FALLBACK.lat) < 0.5 && Math.abs(h.lon - FALLBACK.lon) < 0.5 : true;
  return {
    key: near ? DB_PLACE : `${h.lat.toFixed(2)},${h.lon.toFixed(2)}`,
    name: near ? FALLBACK.name : (h.name || 'Home'),
    lat: ok ? h.lat : FALLBACK.lat, lon: ok ? h.lon : FALLBACK.lon,
    std: -Math.max(jan, jul), tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    saved: near, // weather is saved only for the Grapevine area so far
  };
}

const cache = new Map();

/** The saved row for a place and 'YYYY-MM-DD', or null (nothing saved, or not signed in). Cached for the session. */
export async function almanacDay(place, day) {
  if (!place.saved) return null;
  const k = `${place.key}|${day}`, hit = cache.get(k);
  if (hit && Date.now() - hit.at < 30 * 60 * 1000) return hit.row;
  try {
    const sb = await supabase();
    const { data, error } = await sb.from('almanac_days').select('conditions,temp_hi,temp_lo,hourly,observed').eq('place', place.key).eq('day', day).maybeSingle();
    if (error) return null;
    cache.set(k, { row: data, at: Date.now() });
    return data;
  } catch { return null; }
}

const fmt = (m) => { m = Math.round(m); const h = Math.floor(m / 60) % 24, mi = m % 60; return `${h % 12 || 12}:${String(mi).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`; };
export const clockOf = fmt;
