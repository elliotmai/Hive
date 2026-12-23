/*
 * Flight Watch's morning look (netlify/functions/flights-scan.mjs):
 *   1. fares on the routes you watch (SerpApi's Google Flights, kept under the
 *      monthly search cap, the airlines you chose only),
 *   2. events worth flying to (Claude with web search), each with the evening
 *      before / morning after times Hive suggests and a live fare when it can,
 *   3. everyone's Google Calendar, checked for the whole trip,
 *   4. a phone ping (Hive notify) for the ones that fit.
 * It never books or buys anything. Outside calls take `f`/`claude` for tests.
 */
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { addDays, airlineCodes, applyVerdicts, conflictKey, fitTrip, flightsLink, isDay, planLine, proposeTimes, searchStatus, watchSearchable, weekendWindows } from '../../src/hive/flightsModel.js';
import { denFor, hiveUrl } from './finances.mjs';
import { load as loadCalendar, MAX_DAYS } from './googleCalendar.mjs';
import { loadTrips } from './actions/wander.mjs';
import { householdMembers, householdOf } from './household.mjs';
import { env } from './shared.mjs';
import { FlightError, monthKey, monthlyCap, searchKey } from './hiveFlights.mjs';

export const EVENT_MODEL = 'claude-sonnet-5-5';
const HOME_TZ = 'America/Chicago';

/* ------------------------------------------------------------ fares -- */

const stamp = (t) => (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(String(t || '')) ? String(t).replace(' ', 'T') : '');

/**
 * Offers out of a SerpApi Google Flights answer: the cheapest first. Each is
 * { price, airline, number, from, to, depart_at, arrive_at, stops }.
 * `airlines` (IATA codes) keeps only flights whose every segment is one of them.
 */
export function parseOffers(body, { airlines = [] } = {}) {
  const out = [];
  for (const o of [...(body?.best_flights || []), ...(body?.other_flights || [])]) {
    const segs = Array.isArray(o.flights) ? o.flights : [];
    const first = segs[0];
    const last = segs[segs.length - 1];
    const price = Number(o.price);
    if (!first || !Number.isFinite(price) || price <= 0) continue;
    const codes = segs.map((s) => String(s.flight_number || '').split(/\s+/)[0].toUpperCase());
    if (airlines.length && !codes.every((c) => airlines.includes(c))) continue;
    out.push({
      price: Math.round(price),
      airline: String(first.airline || '').slice(0, 60),
      // Every flight of the trip, so a one-stop shows both numbers: "F9 1405 + F9 2188".
      number: segs.map((x) => String(x.flight_number || '').trim()).filter(Boolean).join(' + ').slice(0, 20),
      from: first.departure_airport?.id || '',
      to: last.arrival_airport?.id || '',
      depart_at: stamp(first.departure_airport?.time),
      arrive_at: stamp(last.arrival_airport?.time),
      stops: segs.length - 1,
      token: String(o.departure_token || '').slice(0, 2000),
    });
  }
  return out.filter((o) => o.depart_at).sort((a, b) => a.price - b.price || a.stops - b.stops);
}

/**
 * One search of Google Flights through SerpApi. Returns offers, or null when it
 * couldn't. With `token` (an outbound offer's departure_token) it asks for the
 * RETURN flights of that outbound instead; their price is the whole round trip.
 */
export async function searchFares({ from, to, out, back, airlines = [], token = '' }, { f = fetch, key = searchKey() } = {}) {
  if (!key) return null;
  const q = new URLSearchParams({ engine: 'google_flights', departure_id: from, arrival_id: to, outbound_date: out, return_date: back, currency: 'USD', hl: 'en', type: '1', api_key: key });
  if (airlines.length) q.set('include_airlines', airlines.join(','));
  if (token) q.set('departure_token', token);
  try {
    const res = await f(`https://serpapi.com/search.json?${q}`, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) { console.warn('[flights] fare search answered', res.status); return null; }
    return parseOffers(await res.json(), { airlines });
  } catch (e) { console.warn('[flights] fare search failed:', e.name); return null; }
}

/* ----------------------------------------------------------- events -- */

const EVENT_TOOL = {
  name: 'report_events',
  description: 'Report the events you found, soonest first. Only events with a confirmed date. An empty list is fine.',
  input_schema: {
    type: 'object',
    properties: {
      events: {
        type: 'array', maxItems: 8,
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' }, city: { type: 'string' }, state: { type: 'string' },
            airport: { type: 'string', description: 'IATA code of the nearest commercial airport.' },
            start_date: { type: 'string', description: 'YYYY-MM-DD' }, end_date: { type: 'string', description: 'YYYY-MM-DD' },
            url: { type: 'string', description: 'The event page, https.' }, why: { type: 'string', description: 'One short line on why it fits.' },
          },
          required: ['name', 'city', 'airport', 'start_date'],
        },
      },
    },
    required: ['events'],
  },
};

const clipS = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** Events Claude reported, checked: real dates inside the window, a valid airport, an https link. */
export function cleanEvents(raw, { today, daysAhead = 60 } = {}) {
  const out = [];
  const last = addDays(today, daysAhead);
  for (const e of Array.isArray(raw) ? raw : []) {
    const airport = String(e?.airport || '').trim().toUpperCase();
    const start = String(e?.start_date || '').trim();
    let end = String(e?.end_date || '').trim();
    if (!/^[A-Z]{3}$/.test(airport) || !isDay(start) || start <= today || start > last) continue;
    if (!isDay(end) || end < start) end = start;
    const name = clipS(e.name, 120);
    if (!name || out.some((x) => x.name === name && x.start_date === start)) continue;
    const url = /^https:\/\/[^\s]{4,500}$/.test(String(e.url || '').trim()) ? String(e.url).trim() : '';
    out.push({ name, city: clipS([e.city, e.state].filter(Boolean).join(', '), 80), airport, start_date: start, end_date: end, url, why: clipS(e.why, 200) });
  }
  return out.sort((a, b) => a.start_date.localeCompare(b.start_date)).slice(0, 8);
}

/** Ask Claude (with web search) for events matching the watch's interests. */
export async function findEvents(watch, { claude, today }) {
  const where = watch.to_airports.length ? `near these airports: ${watch.to_airports.join(', ')}` : 'anywhere in the United States that a direct or one-stop flight from the home airport reaches easily';
  const system = 'You find public events worth a weekend flight. Search the web for real, dated events and report only those whose dates you confirmed on an event or organizer page. Never invent a date or a link. Call report_events once, last.';
  const content = `Today is ${today}. Home airport(s): ${watch.from_airports.join(', ')}. Interests: ${watch.interests}. Find events starting between ${addDays(today, 2)} and ${addDays(today, watch.days_ahead)}, ${where}. Give the nearest commercial airport for each.`;
  const messages = [{ role: 'user', content }];
  for (let turn = 0; turn < 4; turn++) {
    const r = await claude.messages.create({
      model: EVENT_MODEL, max_tokens: 4000, system, messages,
      tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 5 }, EVENT_TOOL],
    });
    const use = (r.content || []).find((b) => b.type === 'tool_use' && b.name === 'report_events');
    if (use) return cleanEvents(use.input?.events, { today, daysAhead: watch.days_ahead });
    if (r.stop_reason !== 'pause_turn') return [];
    messages.push({ role: 'assistant', content: r.content });
  }
  return [];
}

/* -------------------------------------------------------------- run -- */

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
const realLeg = (o) => ({ kind: 'real', from: o.from, to: o.to, depart_at: o.depart_at, arrive_at: o.arrive_at, airline: o.airline, number: o.number });

export async function startScan(ctx) {
  return ctx.as(async (tx) => {
    await tx`update flights.scans set status = 'failed', finished_at = now(), error = 'Stopped before it finished' where status = 'running' and started_at < now() - interval '20 minutes'`;
    const [busy] = await tx`select id from flights.scans where status = 'running' limit 1`;
    if (busy) return null;
    const [row] = await tx`insert into flights.scans default values returning id`;
    return row.id;
  });
}

async function countSearch(ctx, month) {
  const [row] = await ctx.as((tx) => tx`insert into flights.usage (user_id, month, searches) values (${ctx.person.uid}, ${month}, 1)
    on conflict (user_id, month) do update set searches = flights.usage.searches + 1 returning searches`);
  return row.searches;
}

/** Wander trips this person can see, as { name, start, end, names }: anyone on one is away. A failure means none. */
async function tripsFor(ctx, load = loadTrips) {
  try {
    const trips = await ctx.as(load);
    return trips.filter((t) => t.start_date).map((t) => ({ name: t.name || '', start: t.start_date, end: t.end_date || t.start_date, names: (t.travelers || []).map((p) => String(p.name || '').trim().split(/\s+/)[0].toLowerCase()).filter(Boolean) }));
  } catch (e) {
    console.warn('[flights] trips not read:', e.message);
    return [];
  }
}

/** Everyone's calendar for the window; { events, ok }. A failure just means "not checked". */
async function calendarFor(ctx, today, days, { loadCal = loadCalendar, members = async (uid) => { const h = await householdOf(uid); return h ? householdMembers(h) : []; }, contextOf } = {}) {
  try {
    const to = addDays(today, Math.min(days + 4, MAX_DAYS));
    const out = await loadCal(ctx, { from: today, to, household: true }, { den: denFor(ctx), members, contextOf });
    return { events: out.events || [], trips: await tripsFor(ctx), ok: true };
  } catch (e) {
    console.warn('[flights] calendar not read:', e.message);
    return { events: [], trips: [], ok: false };
  }
}

const JUDGE_MODEL = 'claude-haiku-5-5';
const JUDGE_TOOL = {
  name: 'judge_clashes',
  description: 'For each calendar event, say whether the trip must be called off because of it (strict) or can be worked around (workable).',
  input_schema: {
    type: 'object',
    properties: { verdicts: { type: 'array', items: { type: 'object', properties: {
      id: { type: 'string', description: 'The id given.' }, strict: { type: 'boolean' }, reason: { type: 'string', description: 'One short sentence a person would say.' },
    }, required: ['id', 'strict', 'reason'] } } },
    required: ['verdicts'],
  },
};

/**
 * Claude's call on events the rules could not settle. One request for the whole look.
 * Returns { [conflictKey]: { strict, reason } }; any trouble returns {} and the rules stand.
 */
export async function judgeClashes(items, { claude }) {
  const list = [...new Map(items.map((c) => [conflictKey(c), c])).entries()].slice(0, 30);
  if (!claude || !list.length) return {};
  const lines = list.map(([id, c]) => `${JSON.stringify(id)}: ${c.role === 'host' ? 'the person being visited' : 'the traveler'} ${c.who} has "${clipS(c.title, 120)}" (${c.allDay ? 'all day' : `${c.hours} hours`})`);
  const system = 'A traveler is considering a short visit. You judge calendar events that overlap it. Strict means the visit is a bad idea because of this event: the host would be away from home or unable to host, or the traveler has an obligation that cannot move. Workable means it can be worked around: a dinner, a lunch, a meeting, an appointment, a routine or flexible block. When the title alone is unclear, lean workable and say so. Never treat a trip, travel or being out of town as workable. Call judge_clashes once with every id.';
  try {
    const r = await claude.messages.create({ model: JUDGE_MODEL, max_tokens: 1500, system, tools: [JUDGE_TOOL], tool_choice: { type: 'tool', name: 'judge_clashes' }, messages: [{ role: 'user', content: lines.join('\n') }] });
    const use = (r.content || []).find((b) => b.type === 'tool_use' && b.name === 'judge_clashes');
    const out = {};
    for (const v of use?.input?.verdicts || []) if (list.some(([id]) => id === v?.id) && typeof v.strict === 'boolean') out[v.id] = { strict: v.strict, reason: clipS(v.reason, 160) };
    return out;
  } catch (e) { console.warn('[flights] clash judgment skipped:', e.message); return {}; }
}

/** The per-offer rows kept for each search run: the cheapest ten. */
const KEEP_OFFERS = 10;

/**
 * One look. `only` limits it to one watch (Search now); `eventSearch: false` skips the
 * event search (it needs Claude and is run by the morning look).
 */
export async function runFlights(ctx, scanId, { claude, f = fetch, now = new Date(), send, calendar = calendarFor, contextOf, only = null, eventSearch = true, perScan = Number(env('FLIGHTS_SCAN_CAP', '12')) || 12 } = {}) {
  const fail = async (error) => {
    await ctx.as((tx) => tx`update flights.scans set status = 'failed', finished_at = now(), error = ${String(error).slice(0, 500)} where id = ${scanId}`).catch(() => {});
    return { ok: false, error };
  };
  try {
    const today = now.toISOString().slice(0, 10);
    const watches = only
      ? await ctx.as((tx) => tx`select * from flights.watches where id = ${only} and not archived`)
      : await ctx.as((tx) => tx`select * from flights.watches where watch and not archived order by created_at`);
    if (!watches.length) return fail('Add a watch first so Hive knows what to look for.');
    const month = monthKey(now);
    const [used0] = await ctx.as((tx) => tx`select searches from flights.usage where month = ${month}`);
    let used = used0?.searches ?? 0;
    let spent = 0;
    const cap = monthlyCap();
    const live = Boolean(searchKey());
    const counts = { searches: 0, found: 0, events: 0, notified: 0, skipped: 0, notes: [] };
    const canSearch = () => live && used < cap && spent < perScan;
    const search = async (args) => {
      if (!canSearch()) return null;
      used = await countSearch(ctx, month); spent += 1; counts.searches += 1;
      return searchFares(args, { f });
    };
    /** The return flights for a chosen outbound (one more search), or null: the planned return time stays. */
    const returnFor = async (best, w, { home, dest, out, back, airlines }) => {
      if (!best?.token) return null;
      const r = await search({ from: home, to: dest, out, back, airlines, token: best.token });
      const pick = r?.[0];
      if (!pick || !pick.depart_at || (w.max_price && pick.price > w.max_price)) return null;
      return pick;
    };

    const found = []; // { row, notify }
    const runs = []; // { dedupe, offers }: every fare a search found, kept for the chance's offers and history
    const window = Math.max(...watches.map((w) => w.days_ahead));
    const cal = await calendar(ctx, today, window, { contextOf });
    if (!cal.ok) counts.notes.push('Calendars could not be read, so fits are unchecked.');
    const meName = ctx.person?.name || '';
    const fit = (w, times) => (cal.ok
      ? fitTrip(times, w.who, cal.events, { meName, tz: HOME_TZ, host: w.host, trips: cal.trips })
      : { status: 'unknown', conflicts: [], unknown: [...(w.who.length ? w.who : ['You']), ...(w.host && w.host !== 'me' ? [w.host] : [])], checked: [], host: w.host || '' });

    for (const w of watches) {
      const airlines = airlineCodes(w.airlines);
      const home = w.from_airports[0];
      // 1. Fares on watched routes.
      if (w.to_airports.length) {
        if (!live) counts.notes.push('Add a SerpApi key to check live fares.');
        for (const dest of w.to_airports.slice(0, 4)) {
          for (const win of weekendWindows(today, { count: 2, daysAhead: w.days_ahead, minNights: w.min_nights, maxNights: w.max_nights })) {
            const dedupe = `fare:${home}-${dest}:${win.out}:${win.back}`;
            const offers = await search({ from: home, to: dest, out: win.out, back: win.back, airlines });
            if (offers?.length) runs.push({ dedupe, offers });
            const best = offers?.find((o) => !w.max_price || o.price <= w.max_price);
            if (!best) continue;
            const ret = await returnFor(best, w, { home, dest, out: win.out, back: win.back, airlines });
            const times = { depart_at: best.depart_at, return_at: ret ? ret.depart_at : `${win.back}T12:00` };
            const fitted = fit(w, times);
            found.push({ w, notify: true, row: {
              kind: 'fare', dedupe, title: `${home} to ${dest}`, place: dest, origin: home, dest,
              ...times, legs: ret ? [realLeg(best), realLeg(ret)] : [realLeg(best)], price: ret ? ret.price : best.price, airline: best.airline, link: flightsLink({ origin: home, dest, ...times }), event: null, who: w.who, fit: fitted,
            } });
          }
        }
      }
      // 2. Events worth flying to.
      if (eventSearch && w.interests && claude) {
        let events = [];
        try { events = await findEvents(w, { claude, today }); } catch (e) { counts.notes.push('The event search stopped partway.'); console.warn('[flights] events failed:', e.message); }
        counts.events += events.length;
        for (const ev of events.slice(0, 4)) {
          const times = proposeTimes(ev.start_date, ev.end_date);
          const dedupe = `event:${slug(ev.name)}:${ev.start_date}`;
          const offers = await search({ from: home, to: ev.airport, out: times.depart_at.slice(0, 10), back: times.return_at.slice(0, 10), airlines });
          if (offers?.length) runs.push({ dedupe, offers });
          const best = offers?.find((o) => !w.max_price || o.price <= w.max_price) || null;
          const ret = best ? await returnFor(best, w, { home, dest: ev.airport, out: times.depart_at.slice(0, 10), back: times.return_at.slice(0, 10), airlines }) : null;
          const real = best ? { depart_at: best.depart_at, return_at: ret ? ret.depart_at : times.return_at } : times;
          found.push({ w, notify: true, row: {
            kind: 'event', dedupe, title: ev.name, place: ev.city, origin: home, dest: ev.airport,
            ...real, legs: best ? (ret ? [realLeg(best), realLeg(ret)] : [realLeg(best)]) : [], price: ret ? ret.price : best?.price ?? null, airline: best?.airline || '', link: flightsLink({ origin: home, dest: ev.airport, ...real }),
            event: { name: ev.name, url: ev.url, starts: ev.start_date, ends: ev.end_date, why: ev.why }, who: w.who, fit: fit(w, real),
          } });
        }
      } else if (eventSearch && w.interests && !claude) counts.notes.push('Event search needs the Claude key.');
    }

    // Events the rules could not settle go to Claude once; its verdicts replace the rules' guess.
    const verdicts = await judgeClashes(found.flatMap(({ row }) => row.fit.conflicts.filter((c) => c.ambiguous)), { claude });
    for (const { row } of found) row.fit = applyVerdicts(row.fit, verdicts);

    // Save: new ones are inserted; ones already seen only refresh while still open.
    const fresh = [];
    for (const { w, row } of found) {
      const [had] = await ctx.as((tx) => tx`select id, status from flights.sightings where dedupe = ${row.dedupe}`);
      if (had) {
        if (had.status === 'new' || had.status === 'saved') {
          // A chance that now clashes for good (a trip got added) is passed on, unless the person kept it.
          const pass = row.fit.status === 'busy' && had.status === 'new';
          await ctx.as((tx) => tx`update flights.sightings set legs = ${tx.json(row.legs)}, price = ${row.price}, airline = ${row.airline}, link = ${row.link},
            depart_at = ${row.depart_at}, return_at = ${row.return_at}, fit = ${tx.json(row.fit)}, status = ${pass ? 'dismissed' : had.status}, updated_at = now() where id = ${had.id}`);
          if (pass) counts.skipped += 1;
        }
        continue;
      }
      // A strict clash (someone is away, or a plan can't move) is never suggested.
      if (row.fit.status === 'busy') { counts.skipped += 1; continue; }
      const [made] = await ctx.as((tx) => tx`insert into flights.sightings (watch_id, kind, dedupe, title, place, origin, dest, depart_at, return_at, legs, price, airline, link, event, who, fit)
        values (${w.id}, ${row.kind}, ${row.dedupe}, ${row.title}, ${row.place}, ${row.origin}, ${row.dest}, ${row.depart_at}, ${row.return_at}, ${tx.json(row.legs)}, ${row.price}, ${row.airline},
                ${row.link}, ${row.event ? tx.json(row.event) : null}, ${row.who}, ${tx.json(row.fit)}) returning id`);
      counts.found += 1;
      // A chance whose calendars couldn't all be read is kept, but doesn't ping.
      if (row.fit.status === 'free' || row.fit.status === 'workable') fresh.push({ id: made.id, ...row });
    }

    // Every fare this look found, as one search run per chance: the offers and the price history.
    const batch = randomUUID();
    for (const run of runs) {
      const rows = run.offers.slice(0, KEEP_OFFERS).map((o) => ({ dedupe: run.dedupe, batch, price: o.price, airline: o.airline, number: o.number, origin: o.from, dest: o.to, depart_at: o.depart_at, arrive_at: o.arrive_at, stops: o.stops }));
      await ctx.as((tx) => tx`insert into flights.offers ${tx(rows)}`).catch((e) => console.warn('[flights] offers not kept:', e.message));
    }
    await ctx.as((tx) => tx`delete from flights.offers where seen_at < now() - interval '120 days'`).catch(() => {});

    if (counts.skipped) counts.notes.push(`${counts.skipped} chance${counts.skipped === 1 ? '' : 'es'} left out: someone is away or has a plan that can’t move.`);
    counts.notes = [...new Set(counts.notes)];
    await ctx.as((tx) => tx`update flights.scans set status = 'done', finished_at = now(), result = ${tx.json(counts)}, error = null where id = ${scanId}`);
    if (send && fresh.length) {
      const base = hiveUrl();
      const uid = ctx.person?.uid;
      for (const s of fresh.slice(0, 3)) {
        await send({ user: uid }, {
          title: (s.kind === 'event' ? `${s.title}, ${s.place}` : `${s.title}${s.price ? ` $${s.price}` : ''}`).slice(0, 120),
          message: [planLine(s), s.price && s.kind === 'event' ? `About $${s.price} from ${s.origin}.` : '', s.fit.status === 'workable' ? `Works around: ${(s.fit.conflicts || []).filter((c) => c.severity === 'workable').slice(0, 2).map((c) => c.reason).join(' ')}` : 'Everyone is free.'].filter(Boolean).join(' ').slice(0, 300),
          click: `${base}/#flights`, tags: ['airplane'], priority: 3, app: 'flights',
        }).then(() => { counts.notified += 1; }).catch((e) => console.warn('[flights] notify failed:', e.message));
      }
      if (fresh.length > 3) await send({ user: uid }, { title: `${fresh.length - 3} more flight chances`, message: 'Open Flights to see them.', click: `${base}/#flights`, tags: ['airplane'], priority: 2, app: 'flights' }).catch(() => {});
    }
    return { ok: true, found: counts };
  } catch (e) {
    console.error('[flights] scan failed:', e.message);
    return fail('The look stopped partway. Try again.');
  }
}

/**
 * Search now, for one watch: fares on its routes, right away, under the same
 * monthly cap as the morning look. Never books anything. Throws FlightError when
 * the watch can't be searched (no airports, no key, the cap is used, a look is running).
 */
export async function searchWatchNow(ctx, watchId, opts = {}) {
  if (!/^[0-9a-f-]{36}$/i.test(String(watchId || ''))) throw new FlightError(400, 'Which watch?');
  const [w] = await ctx.as((tx) => tx`select * from flights.watches where id = ${watchId} and not archived`);
  if (!w) throw new FlightError(404, 'That watch isn’t there anymore.');
  const can = watchSearchable(w);
  if (!can.ok) throw new FlightError(409, can.reason);
  const [u] = await ctx.as((tx) => tx`select searches from flights.usage where month = ${monthKey(opts.now || new Date())}`);
  const source = { live: Boolean(searchKey()), used: u?.searches ?? 0, cap: monthlyCap() };
  const gate = searchStatus(source);
  if (!gate.ok) throw new FlightError(409, gate.reason);
  const scanId = await startScan(ctx);
  if (!scanId) throw new FlightError(409, 'A look is already running. Try again when it finishes.');
  const out = await runFlights(ctx, scanId, { ...opts, only: watchId, eventSearch: false });
  if (!out.ok) throw new FlightError(502, out.error);
  return { found: out.found.found, searches: out.found.searches, notes: out.found.notes, used: source.used + out.found.searches, cap: source.cap };
}

/* -------------------------------------------- starting a background scan -- */

export const SCAN_PATH = '/api/flights/scan-background';
export const scanKey = (secret = (env('HIVE_SIGNING_KEY') || env('HIVE_DEV_SIGNING_KEY'))) => (secret ? createHmac('sha256', secret).update('hive-flights-scan').digest('hex') : null);
export function scanKeyOk(given, secret = (env('HIVE_SIGNING_KEY') || env('HIVE_DEV_SIGNING_KEY'))) {
  const want = scanKey(secret);
  if (!want || typeof given !== 'string' || given.length !== want.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(want));
}
/** Ask the background function to run scan `scan` for `uid`. True when Netlify took it. */
export async function kickScan(uid, scan, { f = fetch } = {}) {
  const key = scanKey();
  if (!key) return false;
  try {
    const res = await f(`${hiveUrl()}${SCAN_PATH}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-flights-key': key }, body: JSON.stringify({ uid, scan }), signal: AbortSignal.timeout(8000) });
    return res.status === 202 || res.ok;
  } catch (e) { console.warn('[flights] could not start a look:', e.message); return false; }
}
export async function duePeople(sql) {
  const rows = await sql`select flights.due_people() as uid`;
  return rows.map((r) => r.uid);
}
