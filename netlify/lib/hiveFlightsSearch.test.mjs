import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchWatchNow } from './hiveFlightsFind.mjs';
import { FlightError } from './hiveFlights.mjs';

const seg = (num, from, to, dep, arr) => ({ airline: 'Frontier', flight_number: num, departure_airport: { id: from, time: dep }, arrival_airport: { id: to, time: arr } });
const SERP = {
  best_flights: [{ price: 118, flights: [seg('F9 3790', 'DFW', 'DEN', '2026-12-18 12:05', '2026-12-18 14:29')] }],
  other_flights: [{ price: 139, flights: [seg('WN 55', 'DFW', 'DEN', '2026-12-18 09:00', '2026-12-18 11:00')] }],
};

/** A fake database that answers by what the query says, and remembers the writes. */
function fake({ watch, usage = 0 }) {
  const log = { usage, scans: 0, inserted: 0, offers: 0, updates: [] };
  const tx = (a, ...v) => {
    const sql = Array.isArray(a) ? a.join('?').replace(/\s+/g, ' ').trim() : '';
    if (sql.startsWith('select * from flights.watches')) return Promise.resolve(watch ? [watch] : []);
    if (sql.startsWith('select searches from flights.usage')) return Promise.resolve(log.usage ? [{ searches: log.usage }] : []);
    if (sql.startsWith('insert into flights.usage')) { log.usage += 1; return Promise.resolve([{ searches: log.usage }]); }
    if (sql.startsWith('insert into flights.scans')) { log.scans += 1; return Promise.resolve([{ id: `scan${log.scans}` }]); }
    if (sql.startsWith('select id from flights.scans')) return Promise.resolve([]);
    if (sql.startsWith('select id, status from flights.sightings')) return Promise.resolve([]);
    if (sql.startsWith('insert into flights.sightings')) { log.inserted += 1; return Promise.resolve([{ id: `s${log.inserted}` }]); }
    if (sql.startsWith('insert into flights.offers')) { log.offers += 1; }
    log.updates.push(sql);
    return Promise.resolve([]);
  };
  tx.json = (x) => x;
  return { ctx: { person: { uid: "u1", name: "Test Person" }, as: (fn) => fn(tx) }, log };
}

const DENVER = { id: '11111111-1111-4111-8111-111111111111', name: 'Denver', from_airports: ['DFW'], to_airports: ['DEN'], airlines: [], who: [], interests: '', max_price: 140, min_nights: 2, max_nights: 3, days_ahead: 60, watch: true, archived: false };
const EVENTS_ONLY = { ...DENVER, id: '22222222-2222-4222-8222-222222222222', to_airports: [], interests: 'airshows' };
const fares = async (u) => ({ ok: true, json: async () => JSON.parse(JSON.stringify(SERP).replaceAll('2026-12-18', new URL(u).searchParams.get('outbound_date'))) });
const calendar = async () => ({ ok: true, events: [] });
const NOW = new Date('2026-12-18T14:00:00Z');

test('search now needs a watch that exists and a valid id', async () => {
  const { ctx } = fake({ watch: null });
  await assert.rejects(searchWatchNow(ctx, 'not-an-id'), (e) => e instanceof FlightError && e.status === 400);
  await assert.rejects(searchWatchNow(ctx, DENVER.id), (e) => e instanceof FlightError && e.status === 404);
});

test('an events-only watch has no fares to search, and says why', async () => {
  process.env.SERPAPI_KEY = 'k';
  try {
    const { ctx, log } = fake({ watch: EVENTS_ONLY });
    await assert.rejects(searchWatchNow(ctx, EVENTS_ONLY.id, { now: NOW }), (e) => e.status === 409 && /destination/.test(e.message));
    assert.equal(log.scans, 0);
  } finally { delete process.env.SERPAPI_KEY; }
});

test('no price source: refused before any look starts', async () => {
  delete process.env.SERPAPI_KEY; delete process.env.FLIGHTS_SERPAPI_KEY;
  const { ctx, log } = fake({ watch: DENVER });
  await assert.rejects(searchWatchNow(ctx, DENVER.id, { now: NOW }), (e) => e.status === 409 && /SerpApi key/.test(e.message));
  assert.equal(log.scans, 0);
});

test('the monthly cap stops a search before it starts, and nothing is spent', async () => {
  process.env.SERPAPI_KEY = 'k';
  process.env.FLIGHTS_MONTHLY_CAP = '240';
  try {
    const { ctx, log } = fake({ watch: DENVER, usage: 240 });
    await assert.rejects(searchWatchNow(ctx, DENVER.id, { now: NOW, f: fares, calendar }), (e) => e.status === 409 && /240 searches/.test(e.message));
    assert.equal(log.scans, 0);
    assert.equal(log.usage, 240);
  } finally { delete process.env.SERPAPI_KEY; delete process.env.FLIGHTS_MONTHLY_CAP; }
});

test('a search now checks the fares, counts each search, and keeps the offers it found', async () => {
  process.env.SERPAPI_KEY = 'k';
  try {
    const { ctx, log } = fake({ watch: DENVER, usage: 5 });
    const out = await searchWatchNow(ctx, DENVER.id, { now: NOW, f: fares, calendar });
    assert.equal(out.searches, 2);
    assert.equal(log.usage, 7);
    assert.equal(out.used, 7);
    assert.equal(out.cap, 240);
    assert.equal(log.inserted, 2);
    assert.ok(log.offers >= 2, 'offers are kept for each search that found fares');
    assert.ok(log.updates.some((q) => q.startsWith('update flights.scans set status = \'done\'')));
  } finally { delete process.env.SERPAPI_KEY; }
});
