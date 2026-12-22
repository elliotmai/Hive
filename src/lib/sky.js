/*
 * Sun and moon for a place and a date, computed (no data needed). Shared by the
 * nightly almanac job (netlify/lib/almanac.mjs) and the Calendar's sky
 * (src/hive/DaylightDial.jsx). Sunrise and sunset agree with the Naval
 * Observatory within a minute; the moon is Meeus low precision.
 */
const RAD = Math.PI / 180, TAU = Math.PI * 2;
const sind = (x) => Math.sin(x * RAD), cosd = (x) => Math.cos(x * RAD);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export function moonAstro(jd) {
  const T = (jd - 2451545) / 36525, Lp = 218.3164477 + 481267.88123421 * T, D = 297.8501921 + 445267.1114034 * T,
    M = 357.5291092 + 35999.0502909 * T, Mp = 134.9633964 + 477198.8675055 * T, F = 93.272095 + 483202.0175233 * T;
  const lam = Lp + 6.289 * sind(Mp) + 1.274 * sind(2 * D - Mp) + 0.658 * sind(2 * D) + 0.214 * sind(2 * Mp) - 0.186 * sind(M) - 0.114 * sind(2 * F);
  const ls = 280.46646 + 36000.76983 * T + 1.914602 * sind(M) + 0.019993 * sind(2 * M);
  const psi = (((lam - ls) % 360) + 360) % 360;
  const inc = 180 - D - 6.289 * sind(Mp) + 2.1 * sind(M) - 1.274 * sind(2 * D - Mp) - 0.658 * sind(2 * D) - 0.214 * sind(2 * Mp) - 0.11 * sind(D);
  const bet = 5.128 * sind(F) + 0.2806 * sind(Mp + F) + 0.2777 * sind(Mp - F) + 0.1732 * sind(2 * D - F);
  return { lam, bet, p: psi / 360, k: (1 + cosd(inc)) / 2 };
}

/** Minutes the zone is ahead of UTC on a date (noon UTC), e.g. -360 or -300 in Texas. */
export function zoneOffset(tz, y, m, d) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(Date.UTC(y, m - 1, d, 12)));
  const g = (t) => Number(parts.find((p) => p.type === t).value);
  return (g('hour') - 12) * 60 + g('minute');
}

/** { sunrise, sunset } in local minutes after midnight, and { moonPhase, moonLit }, for 'YYYY-MM-DD'. */
export function skyFor(place, day) {
  const [y, m, d] = day.split('-').map(Number);
  const N = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 864e5) + 1, g = (TAU / 365) * (N - 1);
  const eot = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const off = zoneOffset(place.tz, y, m, d), noon = 720 - 4 * (place.lon - place.std / 4) - eot + (off - place.std);
  const la = place.lat * RAD;
  const hh = (Math.acos(clamp((Math.sin(-0.833 * RAD) - Math.sin(la) * Math.sin(dec)) / (Math.cos(la) * Math.cos(dec)), -1, 1)) / RAD) * 4;
  const jd = (Date.UTC(y, m - 1, d) + (720 - off) * 60000) / 864e5 + 2440587.5, mo = moonAstro(jd);
  return { sunrise: Math.round(noon - hh), sunset: Math.round(noon + hh), moonPhase: Math.min(mo.p, 0.9999), moonLit: mo.k };
}


/** Local solar numbers for a day, for drawing the sky at any minute. */
export function dayAstro(place, day) {
  const [y, m, d] = day.split('-').map(Number);
  const N = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 864e5) + 1, g = (TAU / 365) * (N - 1);
  const eot = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const dec = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const off = zoneOffset(place.tz, y, m, d);
  return { y, m, d, dec, off, noon: 720 - 4 * (place.lon - place.std / 4) - eot + (off - place.std), lat: place.lat, lon: place.lon };
}

/** Sun altitude in degrees at a local minute of the day. */
export function sunAltitude(astro, minute) {
  const hp = ((minute - astro.noon) / 4) * RAD, la = astro.lat * RAD;
  return Math.asin(clamp(Math.sin(la) * Math.sin(astro.dec) + Math.cos(la) * Math.cos(astro.dec) * Math.cos(hp), -1, 1)) / RAD;
}

/** Sun altitude and azimuth (degrees, azimuth from north through east) at a local minute. */
export function sunAltAz(astro, minute) {
  const hp = ((minute - astro.noon) / 4) * RAD, la = astro.lat * RAD, alt = sunAltitude(astro, minute);
  const az = (Math.atan2(Math.sin(hp), Math.cos(hp) * Math.sin(la) - Math.tan(astro.dec) * Math.cos(la)) + Math.PI) / RAD;
  return { alt, az };
}

/** Moon altitude and azimuth (degrees) at a local minute, with parallax, and its phase. */
export function moonAltAz(astro, minute) {
  const jd = (Date.UTC(astro.y, astro.m - 1, astro.d) + (minute - astro.off) * 60000) / 864e5 + 2440587.5, a = moonAstro(jd);
  const eps = 23.4393 * RAD, l = a.lam * RAD, b = a.bet * RAD, la = astro.lat * RAD;
  const ra = Math.atan2(Math.sin(l) * Math.cos(eps) - Math.tan(b) * Math.sin(eps), Math.cos(l));
  const dec = Math.asin(Math.sin(b) * Math.cos(eps) + Math.cos(b) * Math.sin(eps) * Math.sin(l));
  const H = (((280.46061837 + 360.98564736629 * (jd - 2451545)) % 360) + astro.lon) * RAD - ra;
  let alt = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(H)) / RAD;
  alt -= 0.95 * cosd(alt);
  const az = (Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(la) - Math.tan(dec) * Math.cos(la)) + Math.PI) / RAD;
  return { alt, az, phase: Math.min(a.p, 0.9999), lit: a.k };
}

export const MOON_NAMES = (p) => (p < 0.03 || p > 0.97 ? 'New moon' : p < 0.22 ? 'Waxing crescent' : p < 0.28 ? 'First quarter' : p < 0.47 ? 'Waxing gibbous' : p < 0.53 ? 'Full moon' : p < 0.72 ? 'Waning gibbous' : p < 0.78 ? 'Last quarter' : 'Waning crescent');
