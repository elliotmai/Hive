import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowSquareOut, ArrowsClockwise, AirplaneTakeoff, AirplaneTilt, BookmarkSimple, CalendarCheck, CalendarX, CaretLeft, Check, Plus, Question, Trash, X,
} from '@phosphor-icons/react';
import '@/styles/flights.css';
import { callApi } from '@/data/api';
import { AIRLINES, FIT_LABEL, airlineCodes, airportCodes, dayTime, money, names, planLine, whenLabel } from './flightsModel';

/**
 * Flight Watch: watches flights on the airlines you choose between places you
 * choose, looks for things worth flying to (an airshow, a game), checks every
 * traveler's calendar, pings your phone, and, when you approve one, makes a
 * Wander trip. It never books or buys anything. Yours alone
 * (netlify/functions/flights.mjs); the view sits in [data-private] (Hive.jsx).
 */
const TABS = [['chances', 'Chances'], ['watches', 'Watches'], ['source', 'Prices']];
const FILTERS = [['open', 'Open'], ['saved', 'Saved'], ['approved', 'Trips made'], ['dismissed', 'Passed']];
const PRESETS = [
  { id: 'weekends', name: 'Weekend trips', blurb: 'Fares on routes you pick, Friday out and Sunday or Monday back.', form: { name: 'Weekend trips', from_airports: 'DFW', to_airports: '', airlines: [], who: '', interests: '', max_price: '', min_nights: 2, max_nights: 3, days_ahead: 60, watch: true } },
  { id: 'events', name: 'Airshows and events', blurb: 'Hive searches the web for things worth a flight, then checks flights and calendars.', form: { name: 'Events worth a flight', from_airports: 'DFW', to_airports: '', airlines: [], who: '', interests: 'airshows, fly-ins, rodeos, college football', max_price: '', min_nights: 2, max_nights: 3, days_ahead: 60, watch: true } },
];

const fitOf = (s) => s.fit?.status || 'unknown';

export function Flights({ onHome, signedIn }) {
  const [state, setState] = useState({ loading: true });
  const [tab, setTab] = useState('chances');
  const [filter, setFilter] = useState('open');
  const [sheet, setSheet] = useState(null);
  const [note, setNote] = useState(null);
  const [busy, setBusy] = useState(null);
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
  const shown = useMemo(() => sightings.filter((s) => (filter === 'open' ? ['new'].includes(s.status) : s.status === (filter === 'dismissed' ? 'dismissed' : filter))), [sightings, filter]);
  const counts = useMemo(() => ({
    open: sightings.filter((s) => s.status === 'new').length,
    saved: sightings.filter((s) => s.status === 'saved').length,
    approved: sightings.filter((s) => s.status === 'approved').length,
    dismissed: sightings.filter((s) => s.status === 'dismissed').length,
  }), [sightings]);

  const send = useCallback(async (method, body, done) => {
    const r = await callApi('/api/flights', { method, body });
    if (!live.current) return false;
    if (!r.ok) { setNote(r.data?.error || 'That didn’t save. Try again.'); return false; }
    if (done) setNote(done);
    await load();
    return r.data?.id || true;
  }, [load]);

  const looking = state.scan?.status === 'running';
  const poll = useRef(0);
  useEffect(() => {
    if (!looking) return undefined;
    const t = setInterval(() => { poll.current += 1; load(); }, 4000);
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

  const empty = signedIn && !state.loading && !state.error && !watches.length;

  return (
    <div className="fl">
      <header className="fl-top">
        <button type="button" className="fl-home" onClick={onHome}><CaretLeft weight="bold" aria-hidden="true" />Hive</button>
        <h1><AirplaneTilt weight="bold" aria-hidden="true" />Flight Watch</h1>
        {signedIn && watches.length > 0 && <button type="button" className="fl-add" onClick={() => setSheet({ type: 'watch' })}><Plus weight="bold" aria-hidden="true" />Watch</button>}
      </header>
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
                    <>
                      <div className="fl-chips" role="group" aria-label="Show">
                        {FILTERS.map(([v, l]) => <button key={v} type="button" className="fl-chip" aria-pressed={filter === v} onClick={() => setFilter(v)}>{l}<b>{counts[v]}</b></button>)}
                      </div>
                      {!shown.length && <p className="fl-quiet">{filter === 'open' ? (looking ? 'Looking now…' : 'Nothing new yet. Hive looks every morning, or tap Look now.') : 'Nothing here.'}</p>}
                      <ul className="fl-list">
                        {shown.map((s) => <li key={s.id}><Pass s={s} busy={busy === s.id} onApprove={() => setSheet({ type: 'approve', s })} onMark={(status) => send('PATCH', { what: 'sighting', id: s.id, status })} /></li>)}
                      </ul>
                    </>
                  )}

                  {tab === 'watches' && (
                    <ul className="fl-list">
                      {watches.map((w) => (
                        <li key={w.id}>
                          <button type="button" className="fl-watch" onClick={() => setSheet({ type: 'watch', watch: w })}>
                            <span><strong>{w.name}</strong>
                              <small>{w.from_airports.join(', ')} to {w.to_airports.length ? w.to_airports.join(', ') : 'anywhere worth a trip'}{w.airlines.length ? `, ${w.airlines.join(' ')} only` : ''}</small>
                              {w.interests && <small>Looking for: {w.interests}</small>}
                              {w.who.length > 0 && <small>Flying: {w.who.join(', ')}</small>}</span>
                            <span className={`fl-pill${w.watch ? ' is-ok' : ''}`}>{w.watch ? 'On' : 'Off'}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}

                  {tab === 'source' && <Source source={state.source} />}
                </>
              )}
            </div>
          </>
        )}
      </main>
      {sheet?.type === 'watch' && <WatchSheet sheet={sheet} onClose={() => setSheet(null)} send={send} onSaved={(m) => { setNote(m); load(); }} />}
      {sheet?.type === 'approve' && <ApproveSheet s={sheet.s} busy={busy === sheet.s.id} onClose={() => setSheet(null)} onGo={() => approve(sheet.s)} />}
    </div>
  );
}

/* ---------- one chance, drawn like a boarding pass ---------- */

function Pass({ s, busy, onApprove, onMark }) {
  const fit = fitOf(s);
  const real = s.legs?.[0]?.kind === 'real';
  return (
    <article className={`fl-pass is-${fit}${s.status === 'dismissed' ? ' is-passed' : ''}`}>
      <div className="fl-route" aria-label={`${s.origin} to ${s.dest}`}>
        <b>{s.origin}</b><AirplaneTakeoff weight="bold" aria-hidden="true" /><b>{s.dest}</b>
        {s.price !== null && s.price !== undefined && <span className="fl-price">{money(s.price)}</span>}
      </div>
      <div className="fl-body">
        <h3>{s.title}{s.kind === 'event' && s.place ? <small>{s.place}</small> : null}</h3>
        {s.event?.why && <p className="fl-why">{s.event.why}</p>}
        <p className="fl-plan">{planLine(s)}{s.event?.starts ? ` ${s.kind === 'event' ? 'Event' : ''} ${whenLabel(`${s.event.starts}T12:00`).replace(/, .*/, '')}${s.event.ends && s.event.ends !== s.event.starts ? ` to ${whenLabel(`${s.event.ends}T12:00`).replace(/, .*/, '')}` : ''}.` : ''}</p>
        {real ? <p className="fl-real"><AirplaneTilt weight="bold" aria-hidden="true" />{s.airline} {s.legs[0].number} leaves {dayTime(s.legs[0].depart_at)}. Return time is a suggestion.</p> : <p className="fl-real is-plain">Times are a suggestion. Pick the real flight when you look.</p>}
        <p className={`fl-fit is-${fit}`}>
          {fit === 'free' ? <CalendarCheck weight="bold" aria-hidden="true" /> : fit === 'busy' ? <CalendarX weight="bold" aria-hidden="true" /> : <Question weight="bold" aria-hidden="true" />}
          {FIT_LABEL[fit]}
          {fit === 'busy' && s.fit.conflicts?.length > 0 && <small>{s.fit.conflicts.slice(0, 2).map((c) => `${c.who}: ${c.title}`).join('; ')}</small>}
          {s.fit.unknown?.length > 0 && fit !== 'unknown' && <small>Couldn’t see {s.fit.unknown.join(', ')}’s calendar.</small>}
        </p>
      </div>
      <div className="fl-acts">
        {s.status !== 'approved' && s.status !== 'dismissed' && <button type="button" className="fl-btn is-primary" disabled={busy} onClick={onApprove}>{busy ? 'Making…' : 'Make a Wander trip'}</button>}
        {s.status === 'approved' && <span className="fl-pill is-ok"><Check weight="bold" aria-hidden="true" />Trip made in Wander</span>}
        {s.link && s.status !== 'approved' && <a className="fl-btn" href={s.link} target="_blank" rel="noopener noreferrer"><ArrowSquareOut weight="bold" aria-hidden="true" />Google Flights</a>}
        {s.event?.url && <a className="fl-btn is-quiet" href={s.event.url} target="_blank" rel="noopener noreferrer"><ArrowSquareOut weight="bold" aria-hidden="true" />Event page</a>}
        {s.status === 'new' && <button type="button" className="fl-btn is-quiet" onClick={() => onMark('saved')}><BookmarkSimple weight="bold" aria-hidden="true" />Save</button>}
        {(s.status === 'new' || s.status === 'saved') && <button type="button" className="fl-btn is-quiet" onClick={() => onMark('dismissed')}><X weight="bold" aria-hidden="true" />Pass</button>}
        {s.status === 'dismissed' && <button type="button" className="fl-btn is-quiet" onClick={() => onMark('new')}>Bring back</button>}
      </div>
    </article>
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
        ? <p>Hive checks Google Flights through SerpApi’s free plan: {used} of {cap} searches used this month. At the cap it stops checking prices and keeps suggesting events and times. It never spends money.</p>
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
  name: w.name, from_airports: w.from_airports.join(', '), to_airports: w.to_airports.join(', '), airlines: w.airlines, who: w.who.join(', '),
  interests: w.interests, max_price: w.max_price ?? '', min_nights: w.min_nights, max_nights: w.max_nights, days_ahead: w.days_ahead, watch: w.watch,
});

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
    who: names(form.who), interests: form.interests, max_price: form.max_price === '' ? null : Number(form.max_price),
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
        <label>Fly from (airport codes)<input value={form.from_airports} onChange={set('from_airports')} placeholder="DFW, DAL" /></label>
        <label>Fly to (airport codes, or leave empty to look for events)<input value={form.to_airports} onChange={set('to_airports')} placeholder="AUS, DEN" /></label>
        <fieldset><legend>Airlines (none ticked means any)</legend>
          <div className="fl-airlines">{AIRLINES.map(([c, n]) => <button key={c} type="button" className="fl-chip" aria-pressed={form.airlines.includes(c)} onClick={() => toggleAirline(c)}>{n}</button>)}</div>
        </fieldset>
        <label>Who flies (first names; their calendar must be shared with the household)<input value={form.who} onChange={set('who')} placeholder="Nate, Eli" /></label>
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
