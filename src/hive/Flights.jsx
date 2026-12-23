import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AirplaneTakeoff, AirplaneTilt, ArrowSquareOut, Sparkle, WarningCircle, ArrowsClockwise, BookmarkSimple, CalendarCheck, CalendarDots, CalendarX, CaretLeft, Check, MagnifyingGlass, Plus, Question, Trash, X,
} from '@phosphor-icons/react';
import '@/styles/flights.css';
import { callApi } from '@/data/api';
import { FlightMap } from './FlightMap';
import { AskPanel } from './shell/AskPanel';
import { askConfig, askFor } from './shell/askApi';
import { airportFor, airportSuggest } from './flightsAirports';
import { AIRLINES, FIT_LABEL, airlineCodes, airportCodes, dayTime, money, names, planLine, priceStats, searchStatus, watchSearchable, whenLabel } from './flightsModel';

/**
 * Flight Watch: watches flights on the airlines you choose between places you
 * choose, looks for things worth flying to (an airshow, a game), checks every
 * traveler's calendar, pings your phone, and, when you approve one, makes a
 * Wander trip. It never books or buys anything. Yours alone
 * (netlify/functions/flights.mjs); the view sits in [data-private] (Hive.jsx).
 *
 * The map (FlightMap.jsx) draws every open chance from its airports. Each chance
 * opens a sheet with the offers its last search kept and its price history, and
 * Search now checks one watch's fares under the monthly cap.
 * Ask: the header button opens Ask Hive (watches, prices; it never books).
 * The Compare dates grid: not built. Stored fares hold one window per chance, so there is no grid to fill.
 */
const TABS = [['chances', 'Chances'], ['watches', 'Watches'], ['source', 'Prices']];
const FILTERS = [['open', 'Open'], ['saved', 'Saved'], ['approved', 'Trips made'], ['dismissed', 'Passed']];
const PRESETS = [
  { id: 'weekends', name: 'Weekend trips', blurb: 'Fares on routes you pick, Friday out and Sunday or Monday back.', form: { name: 'Weekend trips', from_airports: 'DFW', to_airports: '', airlines: [], who: '', host: '', interests: '', max_price: '', min_nights: 2, max_nights: 3, days_ahead: 60, watch: true } },
  { id: 'events', name: 'Airshows and events', blurb: 'Hive searches the web for things worth a flight, then checks flights and calendars.', form: { name: 'Events worth a flight', from_airports: 'DFW', to_airports: '', airlines: [], who: '', host: '', interests: 'airshows, fly-ins, rodeos, college football', max_price: '', min_nights: 2, max_nights: 3, days_ahead: 60, watch: true } },
];

const fitOf = (s) => s.fit?.status || 'unknown';
const VERDICT = { lowest: 'Lowest Hive has seen for these dates', good: 'In the cheapest quarter of its checks', high: 'High for these dates', usual: 'About what it usually costs' };
/** The one open chance with the lowest known fare, so the screen has one highlight. */
const bestOf = (list) => list.reduce((best, s) => (s.price != null && (!best || s.price < best.price) ? s : best), null)?.id ?? null;
const watchOf = (watches, s) => watches.find((w) => w.id === s.watch_id) || null;

export function Flights({ onHome, signedIn }) {
  const [state, setState] = useState({ loading: true });
  const [tab, setTab] = useState('chances');
  const [filter, setFilter] = useState('open');
  const [asking, setAsking] = useState(false);
  const [sheet, setSheet] = useState(null);
  const [note, setNote] = useState(null);
  const [busy, setBusy] = useState(null);
  const [focusId, setFocusId] = useState(null);
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);

  const load = useCallback(async () => {
    const r = await callApi('/api/flights');
    if (!live.current) return null;
    if (r.ok) { setState({ ...r.data, loading: false }); return r.data; }
    setState((s) => ({ ...s, loading: false, error: r.data?.error || 'Flights couldn’t load. Try again.' }));
    return null;
  }, []);
  useEffect(() => { if (signedIn) load(); else setState({ loading: false }); }, [signedIn, load]);

  const watches = useMemo(() => state.watches || [], [state.watches]);
  const sightings = useMemo(() => state.sightings || [], [state.sightings]);
  const source = state.source || { live: false, used: 0, cap: 240 };
  const shown = useMemo(() => sightings.filter((s) => (filter === 'open' ? ['new'].includes(s.status) : s.status === (filter === 'dismissed' ? 'dismissed' : filter))), [sightings, filter]);
  const counts = useMemo(() => ({
    open: sightings.filter((s) => s.status === 'new').length,
    saved: sightings.filter((s) => s.status === 'saved').length,
    approved: sightings.filter((s) => s.status === 'approved').length,
    dismissed: sightings.filter((s) => s.status === 'dismissed').length,
  }), [sightings]);

  // Every chance that isn't passed, as a route on the map. Its color says whether it is under the watch's top price.
  const { routes, offMap } = useMemo(() => {
    const out = [];
    let missing = 0;
    for (const s of sightings) {
      if (s.status === 'dismissed') continue;
      const o = airportFor(s.origin); const d = airportFor(s.dest);
      if (!o || !d) { missing += 1; continue; }
      const w = watchOf(watches, s);
      const tone = s.price === null || s.price === undefined ? 'none' : w?.max_price && s.price > w.max_price ? 'over' : 'under';
      out.push({ id: s.id, o: { code: o.code, lat: o.lat, lon: o.lon }, d: { code: d.code, lat: d.lat, lon: d.lon }, price: s.price ?? null, tone });
    }
    return { routes: out, offMap: missing };
  }, [sightings, watches]);

  const send = useCallback(async (method, body, done) => {
    const r = await callApi('/api/flights', { method, body });
    if (!live.current) return false;
    if (!r.ok) { setNote(r.data?.error || 'That didn’t save. Try again.'); return false; }
    if (done) setNote(done);
    await load();
    return r.data?.id || true;
  }, [load]);

  const looking = state.scan?.status === 'running';
  useEffect(() => {
    if (!looking) return undefined;
    const t = setInterval(() => { load(); }, 4000);
    return () => clearInterval(t);
  }, [looking, load]);

  const lookNow = async () => {
    setBusy('scan');
    const r = await callApi('/api/flights/scan', { method: 'POST', body: {} });
    if (!live.current) return;
    setBusy(null);
    if (!r.ok) { setNote(r.data?.error || 'Hive couldn’t start the look.'); return; }
    setNote(r.data.busy ? 'A look is already running.' : 'Looking now. New chances show up here and ping your phone.');
    load();
  };

  const searchNow = async (w) => {
    setBusy(`search:${w.id}`);
    const r = await callApi('/api/flights/search', { method: 'POST', body: { id: w.id } });
    if (!live.current) return;
    setBusy(null);
    if (!r.ok) { setNote(r.data?.error || 'Hive couldn’t search that now. Try again.'); load(); return; }
    const d = r.data;
    setNote(`Searched ${w.name}: ${d.searches} ${d.searches === 1 ? 'search' : 'searches'}, ${d.found} new ${d.found === 1 ? 'chance' : 'chances'}. ${d.used} of ${d.cap} used this month.`);
    load();
  };

  const approve = async (s) => {
    setBusy(s.id);
    const r = await callApi('/api/flights/approve', { method: 'POST', body: { id: s.id } });
    if (!live.current) return;
    setBusy(null);
    setSheet(null);
    if (!r.ok) { setNote(r.data?.error || 'Wander wouldn’t make the trip. Try again.'); return; }
    setNote([r.data.already ? 'That trip was already made.' : 'Made the trip in Wander. Nothing was booked: pick and buy the flights yourself.', ...(r.data.notes || [])].join(' '));
    load();
  };

  const bestId = useMemo(() => (filter === 'open' ? bestOf(shown) : null), [filter, shown]);
  const openChance = (id) => { setFocusId(id); setSheet({ type: 'see', id }); };
  const chance = sheet?.type === 'see' ? sightings.find((s) => s.id === sheet.id) : null;
  const empty = signedIn && !state.loading && !state.error && !watches.length;

  return (
    <div className="fl">
      <header className="fl-top">
        <button type="button" className="fl-home" onClick={onHome}><CaretLeft weight="bold" aria-hidden="true" />Hive</button>
        <h1><AirplaneTilt weight="bold" aria-hidden="true" />Flight Watch</h1>
        {signedIn && <button type="button" className="fl-add" aria-label="Ask Hive" onClick={() => setAsking(true)}><Sparkle weight="fill" aria-hidden="true" /><span className="fl-add-label">Ask</span></button>}
        {signedIn && watches.length > 0 && <button type="button" className="fl-add" aria-label="New watch" onClick={() => setSheet({ type: 'watch' })}><Plus weight="bold" aria-hidden="true" /><span className="fl-add-label">Watch</span></button>}
      </header>
      {asking && <AskPanel {...askConfig('flights')} {...askFor('flights')} onChanged={() => load()} onClose={() => setAsking(false)} />}
      <main className="fl-main">
        {!signedIn && <div className="fl-empty"><h2>Sign in to Hive to watch flights</h2><p>Flight Watch reads your calendars, so Hive needs to know it’s you.</p></div>}
        {signedIn && (
          <>
            {watches.length > 0 && (
              <section className="fl-band" aria-label="Summary">
                <div className="fl-hero">
                  <strong>{counts.open}</strong>
                  <span>{counts.open === 1 ? 'new chance to fly' : 'new chances to fly'}</span>
                </div>
                <button type="button" className="fl-look" disabled={busy === 'scan' || looking} onClick={lookNow}>
                  <ArrowsClockwise weight="bold" aria-hidden="true" className={looking ? 'is-spin' : ''} />{looking ? 'Looking…' : 'Look now'}
                </button>
                <p className="fl-last">{state.scan?.finished_at ? `Last looked ${new Date(state.scan.finished_at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.` : 'Looks every morning.'}{state.scan?.status === 'failed' ? ` ${state.scan.error || ''}` : ''}</p>
              </section>
            )}
            <div className="fl-page">
              {watches.length > 0 && !source.live && (
                <div className="fl-warn" role="status">
                  <WarningCircle weight="bold" aria-hidden="true" />
                  <span><strong>Fares aren’t connected yet.</strong> Hive can’t read real flight times, flight numbers or prices, so every time below is only a suggestion. Once a SerpApi key is added, Look now and Search now fill them in.</span>
                </div>
              )}
              {note && <div className="fl-note" role="status"><span>{note}</span><button type="button" onClick={() => setNote(null)} aria-label="Dismiss"><X weight="bold" aria-hidden="true" /></button></div>}
              {state.error && !watches.length && <div className="fl-empty"><h2>Flight Watch couldn’t load</h2><p>{state.error}</p><button type="button" className="fl-btn" onClick={load}><ArrowsClockwise weight="bold" aria-hidden="true" />Try again</button></div>}
              {state.loading && !state.error && <p className="fl-quiet">Loading…</p>}

              {empty && (
                <section className="fl-start" aria-labelledby="fl-start-h">
                  <h2 id="fl-start-h">What should Hive watch for?</h2>
                  <p>Hive looks every morning, checks your calendar and anyone you name, and pings your phone. It never books anything: when one looks good, you approve it and Hive builds the Wander trip.</p>
                  <ul className="fl-presets">
                    {PRESETS.map((p) => (
                      <li key={p.id}><button type="button" className="fl-preset" onClick={() => setSheet({ type: 'watch', preset: p.form })}><strong>{p.name}</strong><span>{p.blurb}</span></button></li>
                    ))}
                  </ul>
                </section>
              )}

              {watches.length > 0 && (
                <>
                  <div className="fl-tabs" role="tablist" aria-label="Flight Watch">
                    {TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'is-on' : ''} onClick={() => setTab(id)}>{label}</button>)}
                  </div>

                  {tab === 'chances' && (
                    <div className="fl-split">
                      {routes.length > 0 && (
                        <section className="fl-split-map" aria-label="Map of chances">
                          <FlightMap routes={routes} focus={focusId} onPick={openChance} describedBy="fl-map-key" />
                          <p id="fl-map-key" className="fl-map-key">
                            Solid routes are under your top price. Dashed routes are over it. Tap a price to see its flights.
                            {offMap > 0 ? ` ${offMap} ${offMap === 1 ? 'chance is' : 'chances are'} not on the map, because the airport isn’t in the list.` : ''}
                          </p>
                        </section>
                      )}
                      <div className="fl-split-list">
                        <div className="fl-chips" role="group" aria-label="Show">
                          {FILTERS.map(([v, l]) => <button key={v} type="button" className="fl-chip" aria-pressed={filter === v} onClick={() => setFilter(v)}>{l}<b>{counts[v]}</b></button>)}
                        </div>
                        {!shown.length && <p className="fl-quiet">{filter === 'open' ? (looking ? 'Looking now…' : 'Nothing new yet. Hive looks every morning, or tap Look now.') : 'Nothing here.'}</p>}
                        <ul className="fl-list">
                          {shown.map((s) => (
                            <li key={s.id}>
                              <Pass s={s} best={s.id === bestId} busy={busy === s.id} onSee={() => openChance(s.id)} onApprove={() => setSheet({ type: 'approve', s })} onMark={(status) => send('PATCH', { what: 'sighting', id: s.id, status })} />
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  )}

                  {tab === 'watches' && (
                    <ul className="fl-list">
                      {watches.map((w) => {
                        const gate = watchGate(w, source, looking);
                        return (
                          <li key={w.id}>
                            <div className="fl-watch-row">
                              <button type="button" className="fl-watch" onClick={() => setSheet({ type: 'watch', watch: w })}>
                                <span><strong>{w.name}</strong>
                                  <small>{w.from_airports.join(', ')} to {w.to_airports.length ? w.to_airports.join(', ') : 'anywhere worth a trip'}{w.airlines.length ? `, ${w.airlines.join(' ')} only` : ''}</small>
                                  {w.interests && <small>Looking for: {w.interests}</small>}
                                  {w.who.length > 0 && <small>Flying: {w.who.join(', ')}</small>}</span>
                                <span className={`fl-pill${w.watch ? ' is-ok' : ''}`}>{w.watch ? 'On' : 'Off'}</span>
                              </button>
                              <div className="fl-search">
                                <button type="button" className="fl-btn" disabled={!gate.ok || busy === `search:${w.id}`} aria-describedby={gate.ok ? undefined : `gate-${w.id}`} onClick={() => searchNow(w)}>
                                  <MagnifyingGlass weight="bold" aria-hidden="true" />{busy === `search:${w.id}` ? 'Searching…' : 'Search now'}
                                </button>
                                {!gate.ok && <small id={`gate-${w.id}`}>{gate.reason}</small>}
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  {tab === 'source' && <Source source={source} />}
                </>
              )}
            </div>
          </>
        )}
      </main>
      {sheet?.type === 'watch' && <WatchSheet sheet={sheet} onClose={() => setSheet(null)} send={send} onSaved={(m) => { setNote(m); load(); }} />}
      {sheet?.type === 'approve' && <ApproveSheet s={sheet.s} busy={busy === sheet.s.id} onClose={() => setSheet(null)} onGo={() => approve(sheet.s)} />}
      {sheet?.type === 'see' && chance && (
        <ChanceSheet s={chance} w={watchOf(watches, chance)} source={source} looking={looking} busy={busy === `search:${chance.watch_id}`} onClose={() => setSheet(null)} onSearch={searchNow} onApprove={() => setSheet({ type: 'approve', s: chance })} />
      )}
    </div>
  );
}

/** Whether Search now is open for a watch, and the plain reason if it is not. */
function watchGate(w, source, looking) {
  if (w.archived) return { ok: false, reason: 'Archived. Turn it back on to search.' };
  const can = watchSearchable(w);
  if (!can.ok) return can;
  return searchStatus(source, { running: looking });
}

/* ---------- one chance, drawn like a boarding pass ---------- */

function Pass({ s, best, busy, onSee, onApprove, onMark }) {
  const fit = fitOf(s);
  const real = s.legs?.[0]?.kind === 'real';
  const verdict = priceStats(s.history, s.price)?.verdict;
  return (
    <article className={`fl-pass is-${fit}${s.status === 'dismissed' ? ' is-passed' : ''}${best ? ' is-best' : ''}`}>
      <div className="fl-route" role="img" aria-label={`${s.origin} to ${s.dest}`}>
        <b>{s.origin}</b><AirplaneTakeoff weight="bold" aria-hidden="true" /><b>{s.dest}</b>
        {s.price !== null && s.price !== undefined && <span className="fl-price">{money(s.price)}</span>}
      </div>
      <div className="fl-body">
        <h3>{s.title}{s.kind === 'event' && s.place ? <small>{s.place}</small> : null}</h3>
        {s.event?.why && <p className="fl-why">{s.event.why}</p>}
        {verdict && <p className="fl-verdict">{VERDICT[verdict]}.</p>}
        <p className="fl-plan">{planLine(s)}{s.event?.starts ? ` ${s.kind === 'event' ? 'Event' : ''} ${whenLabel(`${s.event.starts}T12:00`).replace(/, .*/, '')}${s.event.ends && s.event.ends !== s.event.starts ? ` to ${whenLabel(`${s.event.ends}T12:00`).replace(/, .*/, '')}` : ''}.` : ''}</p>
        {real ? <p className="fl-real"><AirplaneTilt weight="bold" aria-hidden="true" />{s.airline} {s.legs[0].number} leaves {dayTime(s.legs[0].depart_at)}.{s.legs[1]?.kind === 'real' ? ` Back on ${s.legs[1].number}, ${dayTime(s.legs[1].depart_at)}.` : ' Return time is a suggestion.'}</p> : <p className="fl-real is-plain">Times are a suggestion. Pick the real flight when you look.</p>}
        <p className={`fl-fit is-${fit}`}>
          {fit === 'free' ? <CalendarCheck weight="bold" aria-hidden="true" /> : fit === 'busy' ? <CalendarX weight="bold" aria-hidden="true" /> : fit === 'workable' ? <CalendarDots weight="bold" aria-hidden="true" /> : <Question weight="bold" aria-hidden="true" />}
          {FIT_LABEL[fit]}
          {(fit === 'busy' || fit === 'workable') && s.fit.conflicts?.length > 0 && <small>{s.fit.conflicts.slice(0, 2).map((c) => c.reason || `${c.who}: ${c.title}`).join(' ')}</small>}
          {s.fit.unknown?.length > 0 && fit !== 'unknown' && <small>Couldn’t see {s.fit.unknown.join(', ')}’s calendar.</small>}
        </p>
      </div>
      <div className="fl-acts">
        {best && <span className="fl-pill is-ok"><Check weight="bold" aria-hidden="true" />Best price</span>}
        <button type="button" className="fl-btn" onClick={onSee}><ArrowSquareOut weight="bold" aria-hidden="true" />Flights and prices</button>
        {s.status !== 'approved' && s.status !== 'dismissed' && <button type="button" className="fl-btn is-primary" disabled={busy} onClick={onApprove}>{busy ? 'Making…' : 'Make a Wander trip'}</button>}
        {s.status === 'approved' && <span className="fl-pill is-ok"><Check weight="bold" aria-hidden="true" />Trip made in Wander</span>}
        {s.status === 'new' && <button type="button" className="fl-btn is-quiet" onClick={() => onMark('saved')}><BookmarkSimple weight="bold" aria-hidden="true" />Save</button>}
        {(s.status === 'new' || s.status === 'saved') && <button type="button" className="fl-btn is-quiet" onClick={() => onMark('dismissed')}><X weight="bold" aria-hidden="true" />Pass</button>}
        {s.status === 'dismissed' && <button type="button" className="fl-btn is-quiet" onClick={() => onMark('new')}>Bring back</button>}
      </div>
    </article>
  );
}

/* ---------- a chance's sheet: its offers, its price against the usual, and Search now ---------- */

function ChanceSheet({ s, w, source, looking, busy, onClose, onSearch, onApprove }) {
  const stats = priceStats(s.history, s.price);
  const gate = w ? watchGate(w, source, looking) : { ok: false, reason: 'The watch for this chance is gone.' };
  const used = source.used ?? 0;
  const cap = source.cap ?? 240;
  const pct = Math.min(100, Math.round((used / Math.max(1, cap)) * 100));
  const checks = s.history?.length || 0;
  const priceLine = (() => {
    if (!stats) return `Hive needs three checks before it can say whether this is a good price. This one has ${checks}.`;
    const range = `Usual ${money(stats.usual[0])} to ${money(stats.usual[1])}, from ${stats.count} checks.`;
    if (stats.verdict === 'lowest') return `The lowest Hive has seen for these dates. ${range}`;
    if (stats.verdict === 'good') return `In the cheapest quarter of its checks. ${range}`;
    if (stats.verdict === 'high') return `High for these dates. ${range}`;
    return `About what it usually costs. ${range}`;
  })();
  return (
    <Scrim title={s.title} onClose={onClose}>
      <div className="fl-stack">
        <p className="fl-quiet">{s.origin} to {s.dest}. {whenLabel(`${s.depart_at.slice(0, 10)}T12:00`).replace(/, \d.*/, '')} to {whenLabel(`${s.return_at.slice(0, 10)}T12:00`).replace(/, \d.*/, '')}. {planLine(s)}</p>
        {s.price !== null && s.price !== undefined && (
          <div className="fl-price-big">
            <span>Lowest found for these dates</span>
            <strong>{money(s.price)}</strong>
          </div>
        )}
        <p className="fl-read" role="status">{priceLine}</p>
        {checks >= 2 && <Sparkline history={s.history} />}
        {checks > 0 && <p className="fl-quiet fl-small">Lowest fare in each of {checks} {checks === 1 ? 'check' : 'checks'}: {s.history.map((h) => money(h.low)).join(', ')}.</p>}

        <section aria-labelledby="fl-offers-h" className="fl-offers-wrap">
          <h3 id="fl-offers-h">Flights</h3>
          {s.offers?.length ? (
            <ol className="fl-offers">
              {s.offers.map((o, i) => (
                <li key={`${o.number}-${i}`}>
                  <div>
                    <b>{dayTime(o.depart_at)}</b> to {dayTime(o.arrive_at)}
                    <small>{o.airline}{o.number ? ` ${o.number}` : ''}</small>
                  </div>
                  <div className="fl-offer-price"><b>{money(o.price)}</b><small>{o.stops ? `${o.stops} ${o.stops === 1 ? 'stop' : 'stops'}` : 'Nonstop'}</small></div>
                </li>
              ))}
            </ol>
          ) : <p className="fl-quiet">No flights were kept for this chance. Search now, or open Google Flights to look.</p>}
        </section>

        <section aria-labelledby="fl-search-h" className="fl-searchbox">
          <h3 id="fl-search-h">Search fares now</h3>
          <div className="fl-row">
            <button type="button" className="fl-btn is-primary" disabled={!gate.ok || busy} aria-describedby={gate.ok ? undefined : 'fl-gate'} onClick={() => onSearch(w)}>
              <MagnifyingGlass weight="bold" aria-hidden="true" />{busy ? 'Searching…' : 'Search now'}
            </button>
            <span className="fl-usage">{used} of {cap} searches used this month</span>
          </div>
          <div className="fl-meter" role="img" aria-label={`${used} of ${cap} searches used this month`}><i style={{ width: `${pct}%` }} /></div>
          {!gate.ok && <p id="fl-gate" className="fl-quiet">{gate.reason}</p>}
        </section>

        <div className="fl-row">
          {s.link && <a className="fl-btn" href={s.link} target="_blank" rel="noopener noreferrer"><ArrowSquareOut weight="bold" aria-hidden="true" />Book on Google Flights</a>}
          {s.status !== 'approved' && s.status !== 'dismissed' && <button type="button" className="fl-btn is-quiet" onClick={onApprove}>Make a Wander trip</button>}
        </div>
        <p className="fl-quiet fl-small">Hive never books or buys. Book on Google Flights yourself.</p>
      </div>
    </Scrim>
  );
}

function Sparkline({ history }) {
  const pts = history.map((h) => Number(h.low));
  const lo = Math.min(...pts); const hi = Math.max(...pts);
  const span = Math.max(1, hi - lo);
  const W = 300; const H = 64;
  const xy = pts.map((p, i) => [pts.length === 1 ? W / 2 : (i / (pts.length - 1)) * W, H - 6 - ((p - lo) / span) * (H - 12)]);
  return (
    <svg className="fl-spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <polyline points={xy.map((p) => p.join(',')).join(' ')} />
    </svg>
  );
}

function Source({ source }) {
  const live = Boolean(source?.live);
  const used = source?.used ?? 0;
  const cap = source?.cap ?? 240;
  return (
    <section className="fl-source">
      <h2>Where prices come from</h2>
      {live
        ? <p>Hive checks Google Flights through SerpApi’s free plan: {used} of {cap} searches used this month. Search now and the morning look both count against it. At the cap, Hive stops checking prices and keeps suggesting events and times. It never spends money.</p>
        : <p>No price source is connected yet, so Hive suggests events and times and links you to Google Flights, but can’t read fares. Add a SerpApi key (free plan, 250 searches a month) to turn live prices on.</p>}
      <div className="fl-meter" role="img" aria-label={`${used} of ${cap} searches used`}><i style={{ width: `${Math.min(100, Math.round((used / Math.max(1, cap)) * 100))}%` }} /></div>
      <p className="fl-quiet">Hive never books, buys or holds a seat. Approving a chance only makes a Wander trip, with the flights as planned legs you can edit.</p>
    </section>
  );
}

/* ---------- sheets ---------- */

function Scrim({ title, onClose, children }) {
  return (
    <div className="fl-scrim" onClick={onClose}>
      <div className="fl-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <header><h2>{title}</h2><button type="button" onClick={onClose} aria-label="Close"><X weight="bold" aria-hidden="true" /></button></header>
        {children}
      </div>
    </div>
  );
}

function ApproveSheet({ s, busy, onClose, onGo }) {
  return (
    <Scrim title="Make a Wander trip?" onClose={onClose}>
      <div className="fl-stack">
        <p>{s.title}{s.place ? `, ${s.place}` : ''}: {s.depart_at.slice(0, 10)} to {s.return_at.slice(0, 10)}. {planLine(s)}</p>
        <p className="fl-quiet">Hive makes a trip in Wander with the flights as planned legs{s.who?.length ? ` and ${s.who.join(', ')} as travelers` : ''}. It does not book or buy anything, and you can edit or delete the trip in Wander.</p>
        <div className="fl-row">
          <button type="button" className="fl-btn is-primary" disabled={busy} onClick={onGo}>{busy ? 'Making…' : 'Make the trip'}</button>
          <button type="button" className="fl-btn is-quiet" onClick={onClose}>Not yet</button>
        </div>
      </div>
    </Scrim>
  );
}

const toForm = (w) => ({
  name: w.name, from_airports: w.from_airports.join(', '), to_airports: w.to_airports.join(', '), airlines: w.airlines, who: w.who.join(', '), host: w.host || '',
  interests: w.interests, max_price: w.max_price ?? '', min_nights: w.min_nights, max_nights: w.max_nights, days_ahead: w.days_ahead, watch: w.watch,
});

/**
 * An airport field: type a code or a city, and the list offers the matches from
 * the directory. Picking one replaces the word being typed. Codes can be typed
 * too (any three letters), so an airport the list lacks still works for fares.
 */
function AirportField({ id, label, value, onChange, placeholder }) {
  const [focus, setFocus] = useState(false);
  const last = value.split(/[,;\s]+/).pop() || '';
  const hits = focus && last.trim() ? airportSuggest(last.trim(), 6) : [];
  const codes = airportCodes(value);
  const pick = (code) => {
    const head = value.slice(0, value.length - last.length);
    onChange(`${head}${code}, `);
  };
  return (
    <div className="fl-ap">
      <label htmlFor={id}>{label}</label>
      <input id={id} value={value} onChange={(e) => onChange(e.target.value)} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)} placeholder={placeholder} autoComplete="off" aria-describedby={`${id}-help`} />
      <p id={`${id}-help`} className="fl-quiet fl-small">
        {codes.length ? codes.map((c) => `${c}${airportFor(c) ? ` ${airportFor(c).city}` : ' (not in the list)'}`).join(', ') : 'Type a code or a city.'}
      </p>
      {hits.length > 0 && (
        <ul className="fl-suggest" aria-label="Airport suggestions">
          {hits.map((a) => (
            <li key={a.code}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(a.code)}><b>{a.code}</b> {a.city}</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function WatchSheet({ sheet, onClose, send, onSaved }) {
  const editing = sheet.watch;
  const [form, setForm] = useState(() => (editing ? toForm(editing) : sheet.preset || PRESETS[0].form));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const toggleAirline = (code) => setForm((f) => ({ ...f, airlines: f.airlines.includes(code) ? f.airlines.filter((c) => c !== code) : [...f.airlines, code] }));
  const body = () => ({
    what: 'watch', name: form.name, from_airports: airportCodes(form.from_airports), to_airports: airportCodes(form.to_airports), airlines: airlineCodes(form.airlines),
    who: names(form.who), host: String(form.host || '').trim(), interests: form.interests, max_price: form.max_price === '' ? null : Number(form.max_price),
    min_nights: Number(form.min_nights), max_nights: Number(form.max_nights), days_ahead: Number(form.days_ahead), watch: form.watch,
  });
  const save = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    const r = await callApi('/api/flights', { method: editing ? 'PATCH' : 'POST', body: editing ? { ...body(), id: editing.id } : body() });
    setBusy(false);
    if (!r.ok) { setErr(r.data?.error || 'That didn’t save.'); return; }
    onSaved(editing ? 'Saved.' : 'Watching. Tap Look now, or wait for tomorrow morning.');
    onClose();
  };
  const del = async () => {
    if (!sure) { setSure(true); return; }
    setBusy(true);
    await send('DELETE', { what: 'watch', id: editing.id }, 'Deleted that watch.');
    onClose();
  };
  return (
    <Scrim title={editing ? 'Edit watch' : 'New watch'} onClose={onClose}>
      <form onSubmit={save} className="fl-form">
        <label>Name<input value={form.name} onChange={set('name')} maxLength={80} required /></label>
        <AirportField id="fl-from" label="Fly from (airport codes or city)" value={form.from_airports} onChange={(v) => setForm((f) => ({ ...f, from_airports: v }))} placeholder="DFW, DAL" />
        <AirportField id="fl-to" label="Fly to (airports, or leave empty to look for events)" value={form.to_airports} onChange={(v) => setForm((f) => ({ ...f, to_airports: v }))} placeholder="AUS, DEN" />
        <fieldset><legend>Airlines (none ticked means any)</legend>
          <div className="fl-airlines">{AIRLINES.map(([c, n]) => <button key={c} type="button" className="fl-chip" aria-pressed={form.airlines.includes(c)} onClick={() => toggleAirline(c)}>{n}</button>)}</div>
        </fieldset>
        <label>Who flies (first names; their calendar must be shared with the household)<input value={form.who} onChange={set('who')} placeholder="Nate, Eli" /></label>
        <label>Visiting (their calendar is checked too)<input value={form.host} onChange={set('host')} maxLength={40} placeholder="Me, or a first name. Empty if nobody" /></label>
        <label>Look for events like<input value={form.interests} onChange={set('interests')} maxLength={300} placeholder="airshows, rodeos, football games" /></label>
        <div className="fl-grid">
          <label>Top price ($)<input type="number" inputMode="numeric" min="1" value={form.max_price} onChange={set('max_price')} /></label>
          <label>Look ahead (days)<input type="number" inputMode="numeric" min="3" max="330" value={form.days_ahead} onChange={set('days_ahead')} /></label>
          <label>Fewest nights<input type="number" inputMode="numeric" min="0" max="30" value={form.min_nights} onChange={set('min_nights')} /></label>
          <label>Most nights<input type="number" inputMode="numeric" min="0" max="60" value={form.max_nights} onChange={set('max_nights')} /></label>
        </div>
        <label className="fl-check"><input type="checkbox" checked={form.watch} onChange={(e) => setForm((f) => ({ ...f, watch: e.target.checked }))} />Look every morning and ping my phone</label>
        {err && <p className="fl-err" role="alert">{err}</p>}
        <div className="fl-row">
          <button type="submit" className="fl-btn is-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          {editing && <button type="button" className="fl-btn is-quiet" onClick={del} disabled={busy}><Trash weight="bold" aria-hidden="true" />{sure ? 'Tap again to delete' : 'Delete'}</button>}
        </div>
      </form>
    </Scrim>
  );
}
