/*
 * Almanac: sunrise, sunset, moon phase and weather per place per day.
 * Sun and moon are computed (same formulas as the Calendar dial concept; sunrise
 * within a minute of the Naval Observatory). Weather comes from the airport
 * station's hourly observations (Iowa Environmental Mesonet) and the National
 * Weather Service hourly forecast. Rows are upserted into public.almanac_days.
 */
import { env } from './shared.mjs';
import { SUPABASE_URL } from '../../src/config/supabase.js';
import { skyFor } from '../../src/lib/sky.js';

export { skyFor };

export const PLACES = {
  'grapevine-tx': { name: 'Grapevine, TX', lat: 32.93, lon: -97.08, std: -360, tz: 'America/Chicago', station: 'DFW', nws: 'FWD/69,103' },
};

const CLOUD = { CLR: 0, SKC: 0, NCD: 0, NSC: 0, FEW: 1, SCT: 2, BKN: 3, OVC: 4, VV: 4 };
/** [letter, intensity] from a METAR weather string like '-RA BR' or '+TSRA'. */
export function wxCode(s) {
  const t = String(s || '');
  const k = t.includes('+') ? 3 : t.includes('-') ? 1 : 2;
  if (/TS/.test(t)) return ['T', k];
  if (/SN|SG|PL|GS|IC/.test(t)) return ['S', k];
  if (/RA|SH/.test(t)) return ['R', k];
  if (/DZ/.test(t)) return ['D', 1];
  if (/FG/.test(t)) return ['F', 1];
  if (/BR|HZ|FU/.test(t)) return ['B', 1];
  return [null, 0];
}

/** Station CSV (station,valid,tmpf,skyc1..3,wxcodes; valid is local time) -> { 'YYYY-MM-DD': { hour: entry } }. */
export function parseAsos(csv) {
  const out = {};
  for (const line of String(csv).split('\n').slice(1)) {
    const c = line.split(',');
    if (c.length < 7 || !/^\d{4}-/.test(c[1])) continue;
    const [day, hm] = c[1].split(' '), h = Number(hm.slice(0, 2)), tmp = Number(c[2]);
    if (!Number.isFinite(tmp)) continue;
    const cover = Math.max(...[c[3], c[4], c[5]].map((s) => CLOUD[s] ?? 0));
    const [w, i] = wxCode(c[6] === 'M' ? '' : c[6]);
    ((out[day] ||= {})[h] ||= [Math.round(tmp), cover, w, i]); // first report of the hour
  }
  return out;
}

/** NWS hourly forecast JSON -> same shape, entries flagged as forecast. */
export function parseNws(json, tz) {
  const out = {};
  for (const p of json?.properties?.periods || []) {
    const dt = new Date(p.startTime), f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit' }).formatToParts(dt);
    const g = (t) => f.find((x) => x.type === t).value, day = `${g('year')}-${g('month')}-${g('day')}`, h = Number(g('hour'));
    const s = String(p.shortForecast || '').toLowerCase();
    const cover = /mostly sunny|mostly clear/.test(s) ? 1 : /partly/.test(s) ? 2 : /mostly cloudy/.test(s) ? 3 : /cloudy|overcast|rain|snow|fog|storm|drizzle/.test(s) ? 4 : /sunny|clear/.test(s) ? 0 : 2;
    const k = /heavy/.test(s) ? 3 : /light|slight/.test(s) ? 1 : 2;
    const w = /thunder/.test(s) ? 'T' : /snow|sleet|flurr|ice/.test(s) ? 'S' : /drizzle/.test(s) ? 'D' : /rain|shower/.test(s) ? 'R' : /fog/.test(s) ? 'F' : /haze|smoke|mist/.test(s) ? 'B' : null;
    ((out[day] ||= {})[h] ||= [Math.round(p.temperature), cover, w, w ? k : 0, 1]);
  }
  return out;
}

const COVER = ['Clear', 'Mostly clear', 'Partly cloudy', 'Mostly cloudy', 'Overcast'];
const KIND = { T: 'Thunderstorms', S: 'Snow', R: 'Rain', D: 'Drizzle', F: 'Fog', B: 'Haze' };
const LIGHT = ['', 'Light ', '', 'Heavy '];
/** The day's headline: its worst weather, else its typical cloud cover. */
export function conditionsOf(hours) {
  const list = hours.filter(Boolean);
  const wx = list.filter((e) => e[2]);
  if (wx.length >= 2) { const e = wx.reduce((a, b) => (b[3] > a[3] ? b : a)); return `${LIGHT[e[3]]}${KIND[e[2]]}`.replace(/^(\w)/, (c) => c.toUpperCase()); }
  const mid = list.map((e) => e[1]).sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 2;
  return COVER[mid];
}

/** One almanac_days row; `wx` is an hour -> entry map for the day (may be empty). */
export function buildRow(placeKey, day, wx, { today }) {
  const place = PLACES[placeKey], hours = Array.from({ length: 24 }, (_, h) => wx?.[h] || null);
  const have = hours.filter(Boolean), temps = have.map((e) => e[0]);
  return {
    place: placeKey, day, place_name: place.name, lat: place.lat, lon: place.lon, ...rowSky(place, day),
    temp_hi: temps.length ? Math.max(...temps) : null, temp_lo: temps.length ? Math.min(...temps) : null,
    conditions: have.length ? conditionsOf(have) : null, hourly: have.length ? hours : null,
    observed: day < today && have.length >= 20 && have.every((e) => !e[4]), updated_at: new Date().toISOString(),
  };
}
function rowSky(place, day) { const s = skyFor(place, day); return { sunrise: s.sunrise, sunset: s.sunset, moon_phase: s.moonPhase, moon_lit: s.moonLit }; }

const addDays = (day, n) => new Date(Date.UTC(...day.split('-').map((v, i) => (i === 1 ? v - 1 : +v))) + n * 864e5).toISOString().slice(0, 10);
export const todayIn = (tz, now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(now);

function headers() {
  const key = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!key) throw new Error('Set SUPABASE_SERVICE_ROLE_KEY on Hive');
  return { apikey: key, ...(key.startsWith('sb_') ? {} : { authorization: `Bearer ${key}` }), 'content-type': 'application/json', prefer: 'resolution=merge-duplicates,return=minimal' };
}

async function hasDays(placeKey, f) {
  const res = await f(`${restBase()}?place=eq.${encodeURIComponent(placeKey)}&select=day&limit=1`, { headers: { ...headers(), prefer: 'count=none' } });
  return res.ok && (await res.json()).length > 0;
}
const restBase = () => `${env('SUPABASE_URL', SUPABASE_URL).replace(/\/$/, '')}/rest/v1/almanac_days`;

/**
 * Refresh one place: the last `back` days (observations fill in and lock), today,
 * and the forecast days ahead. Sun and moon are written for every day in range.
 */
export async function refreshPlace(placeKey, { f = fetch, now = new Date(), back } = {}) {
  const place = PLACES[placeKey], today = todayIn(place.tz, now);
  // A place with no saved days yet starts from January 1 of this year; after that, a few days back is enough.
  if (back == null) back = (await hasDays(placeKey, f)) ? 3 : Math.round((Date.parse(today) - Date.parse(`${today.slice(0, 4)}-01-01`)) / 864e5);
  const from = addDays(today, -back);
  const asosUrl = `https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?station=${place.station}&data=tmpf&data=skyc1&data=skyc2&data=skyc3&data=wxcodes&sts=${from}T00:00Z&ets=${addDays(today, 2)}T00:00Z&tz=${encodeURIComponent(place.tz)}&format=onlycomma&latlon=no&missing=M&trace=T&report_type=3&report_type=4`;
  const [asosRes, nwsRes] = await Promise.all([
    f(asosUrl, { signal: AbortSignal.timeout(20000) }),
    f(`https://api.weather.gov/gridpoints/${place.nws}/forecast/hourly`, { headers: { 'user-agent': 'hive-almanac', accept: 'application/geo+json' }, signal: AbortSignal.timeout(20000) }),
  ]);
  const obs = asosRes.ok ? parseAsos(await asosRes.text()) : {}, fc = nwsRes.ok ? parseNws(await nwsRes.json(), place.tz) : {};
  if (!asosRes.ok && !nwsRes.ok) throw new Error(`Weather sources answered ${asosRes.status} and ${nwsRes.status}`);
  const days = [...new Set([...Object.keys(obs), ...Object.keys(fc)])].filter((d) => d >= from).sort();
  const rows = days.map((d) => buildRow(placeKey, d, { ...(fc[d] || {}), ...(obs[d] || {}) }, { today }));
  if (!rows.length) return 0;
  const url = `${restBase()}?on_conflict=place,day`;
  const res = await f(url, { method: 'POST', headers: headers(), body: JSON.stringify(rows) });
  if (!res.ok) throw new Error(`Supabase answered ${res.status}`);
  return rows.length;
}
