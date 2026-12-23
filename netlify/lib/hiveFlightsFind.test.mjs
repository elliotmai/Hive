import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanEvents, findEvents, parseOffers, runFlights, scanKey, scanKeyOk, searchFares } from './hiveFlightsFind.mjs';
import { FlightError, watchFields } from './hiveFlights.mjs';

const seg = (num, from, to, dep, arr, airline = 'American') => ({ airline, flight_number: num, departure_airport: { id: from, time: dep }, arrival_airport: { id: to, time: arr } });
const SERP = {
  best_flights: [{ price: 189, flights: [seg('AA 123', 'DFW', 'FTW', '2026-12-18 19:00', '2026-12-18 19:40')] }],
  other_flights: [
    { price: 99, flights: [seg('WN 55', 'DFW', 'FTW', '2026-12-18 20:00', '2026-12-18 20:40', 'Southwest')] },
    { price: 0, flights: [seg('AA 9', 'DFW', 'FTW', '2026-12-18 21:00', '2026-12-18 21:40')] },
    { price: 150, flights: [seg('AA 1', 'DFW', 'ORD', '2026-12-18 07:00', '2026-12-18 09:00'), seg('WN 2', 'ORD', 'FTW', '2026-12-18 10:00', '2026-12-18 12:00')] },
  ],
};

test('offers are cheapest first, free ones dropped, and the airline filter checks every leg', () => {
  assert.deepEqual(parseOffers(SERP).map((o) => o.price), [99, 150, 189]);
  assert.deepEqual(parseOffers(SERP, { airlines: ['AA'] }).map((o) => o.price), [189]);
  assert.deepEqual(parseOffers(SERP, { airlines: ['AA', 'WN'] })[1], { price: 150, airline: 'American', number: 'AA 1 + WN 2', from: 'DFW', to: 'FTW', depart_at: '2026-12-18T07:00', arrive_at: '2026-12-18T12:00', stops: 1, token: '' });
  assert.deepEqual(parseOffers({}), []);
});

test('searching asks for the chosen airlines and gives up quietly on an error', async () => {
  let url;
  const f = async (u) => { url = u; return { ok: true, json: async () => SERP }; };
  const offers = await searchFares({ from: 'DFW', to: 'FTW', out: '2026-12-18', back: '2026-12-21', airlines: ['AA'] }, { f, key: 'k' });
  assert.equal(offers.length, 1);
  assert.match(url, /engine=google_flights/);
  assert.match(url, /include_airlines=AA/);
  assert.equal(await searchFares({ from: 'DFW', to: 'FTW', out: 'a', back: 'b' }, { f: async () => ({ ok: false, status: 429 }), key: 'k' }), null);
  assert.equal(await searchFares({ from: 'DFW', to: 'FTW', out: 'a', back: 'b' }, { key: '' }), null);
});

test('events are checked: real dates in the window, valid airport, https link', () => {
  const raw = [
    { name: 'Fort Worth Alliance Airshow', city: 'Fort Worth', state: 'TX', airport: 'ftw', start_date: '2026-12-26', end_date: '2026-12-27', url: 'https://airshow.example/x', why: 'Warbirds' },
    { name: 'Past show', city: 'X', airport: 'AUS', start_date: '2026-12-01' },
    { name: 'Too far', city: 'X', airport: 'AUS', start_date: '2027-06-01' },
    { name: 'Bad airport', city: 'X', airport: 'AUSTIN', start_date: '2026-12-26' },
    { name: 'Insecure', city: 'Y', airport: 'DEN', start_date: '2026-12-28', url: 'http://x.example' },
    { name: 'Insecure', city: 'Y', airport: 'DEN', start_date: '2026-12-28' },
  ];
  const got = cleanEvents(raw, { today: '2026-12-18', daysAhead: 60 });
  assert.deepEqual(got.map((e) => [e.name, e.airport, e.url]), [['Fort Worth Alliance Airshow', 'FTW', 'https://airshow.example/x'], ['Insecure', 'DEN', '']]);
});

test('the event search uses web search, continues a paused turn and returns the report', async () => {
  const calls = [];
  const claude = { messages: { create: async (a) => {
    calls.push(a);
    if (calls.length === 1) return { stop_reason: 'pause_turn', content: [{ type: 'server_tool_use' }] };
    return { stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'report_events', input: { events: [{ name: 'Airshow', city: 'Fort Worth', airport: 'FTW', start_date: '2026-12-26' }] } }] };
  } } };
  const out = await findEvents({ from_airports: ['DFW'], to_airports: [], interests: 'airshows', days_ahead: 60 }, { claude, today: '2026-12-18' });
  assert.equal(out.length, 1);
  assert.equal(calls.length, 2);
  assert.ok(calls[0].tools.some((t) => t.type === 'web_search_20250305'));
  assert.match(calls[0].messages[0].content, /airshows/);
});

test('a watch needs a home airport and somewhere to look', () => {
  assert.throws(() => watchFields({ name: 'x', from_airports: '', to_airports: 'AUS' }), (e) => e instanceof FlightError && /airport you fly from/.test(e.message));
  assert.throws(() => watchFields({ name: 'x', from_airports: 'DFW', to_airports: '', interests: '' }), /where to look|what to look for/);
  const ok = watchFields({ name: 'Weekends', from_airports: 'dfw', to_airports: 'aus, den', airlines: 'American, Southwest', who: 'Nate, Eli', interests: '', max_price: '300' });
  assert.deepEqual([ok.from_airports, ok.to_airports, ok.airlines, ok.who, ok.max_price], [['DFW'], ['AUS', 'DEN'], ['AA', 'WN'], ['Nate', 'Eli'], 300]);
  assert.throws(() => watchFields({ name: 'x', from_airports: 'DFW', to_airports: 'AUS', min_nights: 5, max_nights: 2 }), /Fewest nights/);
  assert.throws(() => watchFields({}, { partial: true }), /Nothing to change/);
});

test('the scan key is derived from the signing secret and checked', () => {
  const k = scanKey('s3cret');
  assert.equal(scanKeyOk(k, 's3cret'), true);
  assert.equal(scanKeyOk(k, 'other'), false);
  assert.equal(scanKey(''), null);
});

/** A tiny fake database that answers by what the query says. */
function fakeCtx({ watches }) {
  const log = { inserted: [], updates: [], usage: 0 };
  const tx = (a, ...v) => {
    const sql = a.join('?').replace(/\s+/g, ' ').trim();
    if (sql.startsWith('select * from flights.watches')) return Promise.resolve(watches);
    if (sql.startsWith('select searches from flights.usage')) return Promise.resolve([{ searches: log.usage }]);
    if (sql.startsWith('insert into flights.usage')) { log.usage += 1; return Promise.resolve([{ searches: log.usage }]); }
    if (sql.startsWith('select id, status from flights.sightings')) return Promise.resolve([]);
    if (sql.startsWith('insert into flights.sightings')) { log.inserted.push(v); return Promise.resolve([{ id: `s${log.inserted.length}` }]); }
    log.updates.push(sql);
    return Promise.resolve([]);
  };
  tx.json = (x) => x;
  return { ctx: { person: { uid: 'u1', name: 'Eli Mai' }, as: (fn) => fn(tx) }, log };
}

test('a look: an event gets a fare and a calendar check, and a free one pings once', async () => {
  process.env.SERPAPI_KEY = 'k';
  const watches = [{ id: 'w1', name: 'Events', from_airports: ['DFW'], to_airports: [], airlines: ['AA'], who: ['Nate'], interests: 'airshows', max_price: 400, min_nights: 1, max_nights: 3, days_ahead: 60 }];
  const claude = { messages: { create: async () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'report_events', input: { events: [
    { name: 'Alliance Airshow', city: 'Fort Worth', state: 'TX', airport: 'FTW', start_date: '2026-12-26', end_date: '2026-12-27', url: 'https://airshow.example/a' },
    { name: 'Busy Weekend Show', city: 'Austin', airport: 'AUS', start_date: '2026-12-19', end_date: '2026-12-20' },
  ] } }] }) } };
  const calendar = async () => ({ ok: true, events: [
    { title: 'Wedding', start: '2026-12-19T20:00:00Z', end: '2026-12-19T23:00:00Z', owner: 'Nate Smith', mine: false },
    { title: 'Other', start: '2027-02-01T20:00:00Z', end: '2027-02-01T21:00:00Z', owner: 'Eli Mai', mine: true },
  ] });
  // Fares leave on the day that was asked for, like the real thing.
  const f = async (u) => {
    const day = new URL(u).searchParams.get('outbound_date');
    const body = JSON.parse(JSON.stringify(SERP).replaceAll('2026-12-18', day));
    return { ok: true, json: async () => body };
  };
  const { ctx, log } = fakeCtx({ watches });
  const sent = [];
  const out = await runFlights(ctx, 'scan1', { claude, f, calendar, now: new Date('2026-12-18T14:00:00Z'), send: async (to, n) => sent.push(n) });
  delete process.env.SERPAPI_KEY;
  assert.equal(out.ok, true);
  assert.equal(out.found.found, 1); // the wedding weekend is a strict clash, so it is never suggested
  assert.equal(out.found.skipped, 1);
  assert.ok(out.found.notes.some((n) => /left out/.test(n)));
  assert.equal(out.found.searches, 2);
  assert.equal(log.usage, 2);
  assert.equal(sent.length, 1);
  assert.match(sent[0].title, /Alliance Airshow/);
  assert.match(sent[0].message, /Nate could fly Fri 7:00 PM and be back Mon 8:00 AM/);
  assert.equal(sent[0].app, 'flights');
});

test('a look: visiting someone checks their calendar and trips; dinner works, a trip does not', async () => {
  process.env.SERPAPI_KEY = 'k';
  try {
    const watches = [{ id: 'w1', name: 'Visit', from_airports: ['DFW'], to_airports: [], airlines: [], who: ['Nate'], host: 'me', interests: 'airshows', max_price: 400, min_nights: 1, max_nights: 3, days_ahead: 60 }];
    const claude = { messages: { create: async () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'report_events', input: { events: [
      { name: 'Dinner Weekend Show', city: 'Fort Worth', airport: 'FTW', start_date: '2026-12-26', end_date: '2026-12-27' },
      { name: 'Away Weekend Show', city: 'Austin', airport: 'AUS', start_date: '2027-01-09', end_date: '2027-01-10' },
    ] } }] }) } };
    const calendar = async () => ({ ok: true, trips: [{ name: 'Houston', start: '2027-01-08', end: '2027-01-11', names: ['eli'] }], events: [
      { title: 'Dinner with Sam', start: '2026-12-26T23:30:00Z', end: '2026-12-27T01:30:00Z', owner: 'Eli Mai', mine: true },
      { title: 'Nate lunch', start: '2027-03-01T18:00:00Z', end: '2027-03-01T19:00:00Z', owner: 'Nate Smith', mine: false },
    ] });
    const f = async (u) => ({ ok: true, json: async () => JSON.parse(JSON.stringify(SERP).replaceAll('2026-12-18', new URL(u).searchParams.get('outbound_date'))) });
    const { ctx, log } = fakeCtx({ watches });
    const sent = [];
    const out = await runFlights(ctx, 's', { claude, f, calendar, now: new Date('2026-12-18T14:00:00Z'), send: async (to, n) => sent.push(n) });
    assert.equal(out.found.found, 1);
    assert.equal(out.found.skipped, 1);
    assert.equal(log.inserted.length, 1);
    assert.equal(sent.length, 1);
    assert.match(sent[0].title, /Dinner Weekend Show/);
    assert.match(sent[0].message, /Works around: Eli has Dinner with Sam/);
  } finally { delete process.env.SERPAPI_KEY; }
});

test('a look: Claude judges the in-between clashes, and the rules stand if it fails', async () => {
  process.env.SERPAPI_KEY = 'k';
  try {
    const watches = [{ id: 'w1', name: 'Visit', from_airports: ['DFW'], to_airports: [], airlines: [], who: ['Nate'], host: 'me', interests: 'airshows', max_price: 400, min_nights: 1, max_nights: 3, days_ahead: 60 }];
    const calendar = async () => ({ ok: true, trips: [], events: [{ title: 'Pottery', start: '2026-12-26T23:30:00Z', end: '2026-12-27T01:30:00Z', owner: 'Eli Mai', mine: true }] });
    const f = async (u) => ({ ok: true, json: async () => JSON.parse(JSON.stringify(SERP).replaceAll('2026-12-18', new URL(u).searchParams.get('outbound_date'))) });
    const ev = { type: 'tool_use', name: 'report_events', input: { events: [{ name: 'Show', city: 'Fort Worth', airport: 'FTW', start_date: '2026-12-26', end_date: '2026-12-27' }] } };
    const claudeWith = (strict) => ({ messages: { create: async (a) => (a.model === 'claude-haiku-5-5'
      ? (strict === null ? { content: [] } : { content: [{ type: 'tool_use', name: 'judge_clashes', input: { verdicts: [{ id: 'host|pottery|2', strict, reason: 'Eli is teaching the class.' }] } }] })
      : { stop_reason: 'tool_use', content: [ev] }) } });
    for (const [strict, saved] of [[true, 0], [false, 1], [null, 1]]) {
      const { ctx, log } = fakeCtx({ watches });
      const out = await runFlights(ctx, 's', { claude: claudeWith(strict), f, calendar, now: new Date('2026-12-18T14:00:00Z') });
      assert.equal(out.found.found, saved, `strict=${strict}`);
      assert.equal(log.inserted.length, saved);
    }
  } finally { delete process.env.SERPAPI_KEY; }
});

test('with no price source, events still come with suggested times and a link', async () => {
  delete process.env.SERPAPI_KEY; delete process.env.FLIGHTS_SERPAPI_KEY;
  const watches = [{ id: 'w1', name: 'Events', from_airports: ['DFW'], to_airports: ['AUS'], airlines: [], who: [], interests: 'airshows', max_price: null, min_nights: 1, max_nights: 3, days_ahead: 60 }];
  const claude = { messages: { create: async () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', name: 'report_events', input: { events: [{ name: 'Show', city: 'Fort Worth', airport: 'FTW', start_date: '2026-12-26' }] } }] }) } };
  const { ctx, log } = fakeCtx({ watches });
  const out = await runFlights(ctx, 's', { claude, f: async () => { throw new Error('no network'); }, calendar: async () => ({ ok: false, events: [] }), now: new Date('2026-12-18T14:00:00Z') });
  assert.equal(out.ok, true);
  assert.equal(out.found.searches, 0);
  assert.ok(out.found.notes.some((n) => /SerpApi/.test(n)));
  assert.equal(log.inserted.length, 1);
});

test('a look with no watches says so', async () => {
  const { ctx } = fakeCtx({ watches: [] });
  assert.match((await runFlights(ctx, 's', {})).error, /watch/);
});

test('a fare with a return: the outbound is searched, then its return flights, and the round-trip price wins', async () => {
  process.env.SERPAPI_KEY = 'k';
  try {
    const watches = [{ id: 'w1', name: 'Denver', from_airports: ['DFW'], to_airports: ['DEN'], airlines: [], who: [], interests: '', max_price: 300, min_nights: 2, max_nights: 3, days_ahead: 60 }];
    const urls = [];
    const f = async (u) => {
      urls.push(u);
      const q = new URL(u).searchParams;
      if (q.get('departure_token')) {
        return { ok: true, json: async () => ({ best_flights: [{ price: 241, flights: [seg('F9 3791', 'DEN', 'DFW', `${q.get('return_date')} 17:30`, `${q.get('return_date')} 20:40`, 'Frontier')] }] }) };
      }
      return { ok: true, json: async () => ({ best_flights: [{ price: 118, departure_token: 'tok-1', flights: [seg('F9 3790', 'DFW', 'DEN', `${q.get('outbound_date')} 12:05`, `${q.get('outbound_date')} 14:29`, 'Frontier')] }] }) };
    };
    const { ctx, log } = fakeCtx({ watches });
    const out = await runFlights(ctx, 's', { f, calendar: async () => ({ ok: true, events: [] }), now: new Date('2026-12-18T14:00:00Z') });
    assert.equal(out.ok, true);
    assert.equal(out.found.searches, 4); // two weekends, each an outbound search and a return search
    assert.ok(urls.some((u) => /departure_token=tok-1/.test(u)));
    const [row] = log.inserted;
    const legs = row.find((v) => Array.isArray(v) && v[0]?.kind === 'real');
    assert.deepEqual(legs.map((l) => [l.number, l.from, l.to]), [['F9 3790', 'DFW', 'DEN'], ['F9 3791', 'DEN', 'DFW']]);
    assert.ok(row.includes(241), 'the round-trip price is kept');
  } finally { delete process.env.SERPAPI_KEY; }
});

test('offers carry the token that asks for the return flights', () => {
  assert.equal(parseOffers({ best_flights: [{ price: 118, departure_token: 'abc', flights: [seg('F9 1', 'DFW', 'DEN', '2026-12-18 12:05', '2026-12-18 14:29')] }] })[0].token, 'abc');
});
