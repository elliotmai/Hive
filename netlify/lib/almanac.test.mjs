import test from 'node:test';
import assert from 'node:assert/strict';
import { skyFor, PLACES, parseAsos, parseNws, wxCode, conditionsOf, buildRow, todayIn } from './almanac.mjs';

const hm = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;

test('Dec 21 2026 Grapevine matches the Naval Observatory within a minute', () => {
  const s = skyFor(PLACES['grapevine-tx'], '2026-12-21');
  assert.ok(Math.abs(s.sunrise - (7 * 60 + 27)) <= 1, hm(s.sunrise));
  assert.ok(Math.abs(s.sunset - (17 * 60 + 26)) <= 1, hm(s.sunset));
  assert.equal(Math.round(s.moonLit * 100), 92);
  assert.ok(s.moonPhase > 0.28 && s.moonPhase < 0.47); // waxing gibbous
});

test('summer sunrise uses daylight time', () => {
  const s = skyFor(PLACES['grapevine-tx'], '2026-06-21');
  assert.ok(s.sunrise > 6 * 60 && s.sunrise < 6.5 * 60, hm(s.sunrise));
});

test('weather codes and station rows', () => {
  assert.deepEqual(wxCode('-RA BR'), ['R', 1]);
  assert.deepEqual(wxCode('+TSRA'), ['T', 3]);
  const csv = 'station,valid,tmpf,skyc1,skyc2,skyc3,wxcodes\nDFW,2026-10-01 07:53,72.00,OVC,M,M,-RA\nDFW,2026-10-01 07:59,73.00,BKN,M,M,M\n';
  assert.deepEqual(parseAsos(csv)['2026-10-01'][7], [72, 4, 'R', 1]);
});

test('forecast periods land on the local day and hour', () => {
  const j = { properties: { periods: [{ startTime: '2026-12-22T09:00:00-06:00', temperature: 63, shortForecast: 'Mostly Cloudy' }] } };
  assert.deepEqual(parseNws(j, 'America/Chicago')['2026-12-22'][9], [63, 3, null, 0, 1]);
});

test('a row keeps hi, lo, headline and locks only fully observed past days', () => {
  const hours = Object.fromEntries(Array.from({ length: 24 }, (_, h) => [h, [50 + h, 4, null, 0]]));
  const r = buildRow('grapevine-tx', '2026-12-13', hours, { today: '2026-12-22' });
  assert.equal(r.temp_hi, 73); assert.equal(r.temp_lo, 50); assert.equal(r.conditions, 'Overcast'); assert.equal(r.observed, true);
  assert.equal(buildRow('grapevine-tx', '2026-12-22', hours, { today: '2026-12-22' }).observed, false);
  assert.equal(conditionsOf([[40, 2, 'R', 3], [40, 2, 'R', 1]]), 'Heavy Rain');
  assert.match(todayIn('America/Chicago', new Date('2026-12-22T03:00:00Z')), /2026-12-21/);
});

test('an empty table backfills from January 1; a filled one looks back a few days', async () => {
  const { refreshPlace } = await import('./almanac.mjs');
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_test';
  const urls = [];
  const mk = (have) => async (u) => {
    urls.push(String(u));
    if (String(u).includes('select=day')) return { ok: true, json: async () => (have ? [{ day: '2026-12-01' }] : []) };
    if (String(u).includes('asos.py')) return { ok: true, text: async () => 'station,valid,tmpf,skyc1,skyc2,skyc3,wxcodes\n' };
    if (String(u).includes('api.weather.gov')) return { ok: true, json: async () => ({ properties: { periods: [] } }) };
    return { ok: true };
  };
  const now = new Date('2026-12-22T12:00:00Z');
  await refreshPlace('grapevine-tx', { f: mk(false), now });
  assert.match(urls.find((u) => u.includes('asos.py')), /sts=2026-01-01T00:00Z/);
  urls.length = 0;
  await refreshPlace('grapevine-tx', { f: mk(true), now });
  assert.match(urls.find((u) => u.includes('asos.py')), /sts=2026-12-19T00:00Z/);
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
});
