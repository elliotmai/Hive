import test from 'node:test';
import assert from 'node:assert/strict';
import { skyFor, dayAstro, sunAltitude, moonAltAz, MOON_NAMES } from './sky.js';

const GRAPEVINE = { lat: 32.93, lon: -97.08, std: -360, tz: 'America/Chicago' };

test('noon sun is high in June and low in December', () => {
  const jun = sunAltitude(dayAstro(GRAPEVINE, '2026-06-21'), 780), dec = sunAltitude(dayAstro(GRAPEVINE, '2026-12-21'), 750);
  assert.ok(jun > 75 && jun < 82, jun);
  assert.ok(dec > 30 && dec < 36, dec);
  assert.ok(sunAltitude(dayAstro(GRAPEVINE, '2026-12-21'), 0) < -60);
});

test('Dec 21 2026: moon is up in the afternoon and 92% lit, like the Naval Observatory says', () => {
  const a = dayAstro(GRAPEVINE, '2026-12-21'), s = skyFor(GRAPEVINE, '2026-12-21');
  assert.ok(Math.abs(s.sunrise - 447) <= 1);
  const transit = moonAltAz(a, 22 * 60 + 28);
  assert.ok(transit.alt > 78, transit.alt);
  assert.equal(Math.round(moonAltAz(a, 720).lit * 100), 92); // the almanac quotes the share lit at local noon
  assert.ok(moonAltAz(a, 15 * 60).alt < 1);
  assert.equal(MOON_NAMES(transit.phase), 'Waxing gibbous');
});
