import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowSquareOut, ArrowsClockwise, Binoculars, Car, CaretLeft, CaretRight, Check, MapPin, PencilSimple, Plus, Question, Sliders, Trash, WarningCircle, X,
} from '@phosphor-icons/react';
import '@/styles/land.css';
import { AppShell, DetailSheet, Module, useListView, ASK_EVENT, wantsAssistant } from './shell';
import { LandMap } from './LandMap';
import { callApi } from '@/data/api';
import {
  CONDITIONS, FIELDS, PRESETS, STATUSES, WEIGHTS, driveField, evaluate, hasSpot, headline, scoreColor, splitPlaces, isDriveField, minutesLabel, money, questions, rank, sayCriterion,
} from './landModel';

/**
 * Land: look for land and homes against what you want, and see how far each
 * is from the places that matter (work, a job you are chasing). What you want
 * is a list of rules you edit (a "wish list"), never wired in. Everything is
 * yours alone (netlify/functions/land.mjs). The whole view sits in
 * [data-private] (Hive.jsx), so usage tracking never names what's tapped here.
 */
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage may be blocked */ } },
};
const CACHE_KEY = 'hive.land.cache';
const PICK_KEY = 'hive.land.search';
const cacheRead = () => { try { return JSON.parse(store.get(CACHE_KEY) || 'null'); } catch { return null; } };

const TABS = [['matches', 'Matches'], ['wish', 'Wish list'], ['places', 'Places'], ['finding', 'Finding']];
const KIND_LABEL = { work: 'Work', job: 'A job', family: 'Family', other: 'Other' };
const JOB_STAGE = { interested: 'Interested', preparing: 'Preparing', ready: 'Ready', applied: 'Applied', received: 'Received', screening: 'Screening', interview: 'Interview', offer: 'Offer', accepted: 'Accepted' };
const TRI = [['', 'Not sure'], ['true', 'Yes'], ['false', 'No']];
const triOf = (v) => (v === true ? 'true' : v === false ? 'false' : '');
const clean = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v === '' ? null : v]));

const FORM = [
  ['The place', [['title', 'Name it', 'text', 'Hill Road farm'], ['address', 'Address', 'text', 'Street, town, state'], ['url', 'Link (optional)', 'url', 'Where you saw it'], ['county', 'County', 'text', '']]],
  ['Size and price', [['price', 'Price ($)', 'number', ''], ['acres', 'Land (acres)', 'number', ''], ['field_acres', 'Open field (acres)', 'number', 'Cleared or hay ground']]],
  ['The house', [['beds', 'Bedrooms', 'number', ''], ['baths', 'Bathrooms', 'number', ''], ['sqft', 'Size (sq ft)', 'number', ''], ['year_built', 'Year built', 'number', '']]],
];
const YESNO = [['has_water', 'Water for stock (pond, creek, well)'], ['fenced', 'Fenced'], ['hoa', 'HOA'], ['flood', 'In a flood zone'], ['restricted', 'Deed or zoning limits on farming']];
const BLANK = {
  title: '', address: '', url: '', county: '', price: '', acres: '', field_acres: '', beds: '', baths: '', sqft: '', year_built: '', barns: '', condition: '', neighbors: '',
  has_water: '', fenced: '', hoa: '', flood: '', restricted: '', restrictions: '', notes: '', status: 'new', source: 'manual',
};
const formOf = (l) => Object.fromEntries(Object.keys(BLANK).map((k) => [k, typeof BLANK[k] === 'string' && ['has_water', 'fenced', 'hoa', 'flood', 'restricted'].includes(k) ? triOf(l?.[k]) : (l?.[k] ?? BLANK[k]) === null ? '' : String(l?.[k] ?? BLANK[k])]));
const bodyOf = (form) => {
  const b = clean(form);
  for (const k of ['has_water', 'fenced', 'hoa', 'flood', 'restricted']) b[k] = form[k] === '' ? null : form[k] === 'true';
  return b;
};

export function Land({ onHome, signedIn }) {
  const [state, setState] = useState(() => { const c = cacheRead(); return c ? { loading: true, ...c } : { loading: true }; });
  const [tab, setTab] = useState('matches');
  const [filter, setFilter] = useState('active');
  const [openId, setOpenId] = useState(null);
  const [lastId, setLastId] = useState(null);
  const open = (id) => { setOpenId(id); setLastId(id); };
  const list = useListView('land');
  const [sheet, setSheet] = useState(null);
  const [note, setNote] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [pick, setPick] = useState(() => store.get(PICK_KEY));
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);

  const load = useCallback(async () => {
    const r = await callApi('/api/land');
    if (!live.current) return;
    if (r.ok) {
      const { searches, anchors, listings, jobs = [], feeds = [], scan = null, gmail = 0 } = r.data;
      setState({ loading: false, searches, anchors, listings, jobs, feeds, scan, gmail });
      store.set(CACHE_KEY, JSON.stringify({ searches, anchors, listings, jobs, feeds, scan, gmail }));
    } else setState((s) => ({ ...s, loading: false, error: r.data?.error || 'Land couldn’t load. Try again.' }));
  }, []);
  useEffect(() => { if (signedIn) load(); }, [signedIn, load]);

  const searches = useMemo(() => (state.searches || []).filter((s) => !s.archived), [state.searches]);
  const anchors = useMemo(() => state.anchors || [], [state.anchors]);
  const listings = useMemo(() => state.listings || [], [state.listings]);
  const search = searches.find((s) => s.id === pick) || searches[0] || null;
  const criteria = useMemo(() => search?.criteria || [], [search]);

  const send = useCallback(async (method, body, done) => {
    const r = await callApi('/api/land', { method, body });
    if (!live.current) return false;
    if (r.ok) { if (done) setNote(done); await load(); return r.data?.id || true; }
    setNote(r.data?.error || 'Couldn’t save that. Try again.');
    return r.status === 409 && r.data?.id ? r.data.id : false;
  }, [load]);

  /** Ask public maps about a saved listing (its spot, drive times, flood zone, homes nearby). */
  const enrich = useCallback(async (id, loud = true) => {
    setBusyId(id);
    const r = await callApi('/api/land/enrich', { method: 'POST', body: { id } });
    if (!live.current) return;
    setBusyId(null);
    if (!r.ok) { if (loud) setNote(r.data?.error || 'Couldn’t reach the map services. Try again.'); return; }
    await load();
    const d = r.data;
    if (loud) {
      setNote(d.learned.length
        ? `From public maps: ${d.learned.join(', ')}.${d.needsPlaces ? ' Add a place under Places to see drive times.' : ''}`
        : d.needsAddress ? 'Add an address first so the map can find it.' : 'The map services had nothing new for this one.');
    }
  }, [load]);

  /** After a new place: refresh every listing, one at a time, so drive times show up everywhere. */
  const refreshAll = useCallback(async () => {
    const todo = listings.filter((l) => l.status !== 'passed' && (l.address || l.lat !== null)).slice(0, 25);
    for (let i = 0; i < todo.length && live.current; i += 1) {
      setNote(`Updating drive times… ${i + 1} of ${todo.length}`);
      await enrich(todo[i].id, false);
    }
    if (live.current) setNote(todo.length ? 'Drive times are up to date.' : 'No saved places to update yet.');
  }, [listings, enrich]);

  /** Roles from Job Search as places to be near: save them, find them on the map, then refresh the drive times. */
  const addJobs = useCallback(async (list) => {
    setNote(`Adding ${list.length} ${list.length === 1 ? 'place' : 'places'} from Job Search…`);
    for (const j of list) {
      await callApi('/api/land', { method: 'POST', body: { what: 'anchor', label: `${j.company}: ${j.title}`.slice(0, 80), kind: 'job', address: j.location, job_ref: j.id } });
    }
    await callApi('/api/land/places', { method: 'POST', body: {} });
    if (!live.current) return;
    await load();
    refreshAll();
  }, [load, refreshAll]);
  const jobs = useMemo(() => {
    const have = new Set(anchors.map((a) => a.job_ref).filter(Boolean));
    return (state.jobs || []).filter((j) => !have.has(j.id));
  }, [state.jobs, anchors]);

  // Places found on their own that miss a must are tucked away (not deleted): your wish list is the filter.
  const [showHidden, setShowHidden] = useState(false);
  const hiddenIds = useMemo(() => {
    const out = new Set();
    if (!criteria.length) return out;
    for (const l of listings) if (l.status === 'new' && ['email', 'link'].includes(l.source) && !evaluate(l, criteria).fit) out.add(l.id);
    return out;
  }, [listings, criteria]);
  const ranked = useMemo(() => rank(listings.filter((l) => showHidden || !hiddenIds.has(l.id)), criteria, { status: filter }), [listings, criteria, filter, showHidden, hiddenIds]);
  const counts = useMemo(() => ({
    active: listings.filter((l) => l.status !== 'passed' && (showHidden || !hiddenIds.has(l.id))).length,
    ...Object.fromEntries(STATUSES.filter(([v]) => v !== 'new').map(([v]) => [v, listings.filter((l) => l.status === v).length])),
  }), [listings, showHidden, hiddenIds]);

  const listing = openId ? listings.find((l) => l.id === openId) : null;

  // The map's selection: the card in the middle of the row. Swiping the row, the arrows and the pins all move it.
  const [rulesOpen, setRulesOpen] = useState(false);
  const stripRef = useRef(null);
  const lockUntil = useRef(0);
  const scrollTimer = useRef(0);
  const selId = ranked.some((r) => r.listing.id === lastId) ? lastId : ranked[0]?.listing.id || null;
  const selIndex = ranked.findIndex((r) => r.listing.id === selId);
  const fitCount = ranked.filter((r) => r.fit).length;
  const scrollToCard = useCallback((id, smooth = true) => {
    const box = stripRef.current;
    const el = box?.querySelector(`[data-id="${id}"]`);
    if (!el) return;
    lockUntil.current = Date.now() + 700;
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    box.scrollTo({ left: el.offsetLeft - (box.clientWidth - el.clientWidth) / 2, behavior: smooth && !calm ? 'smooth' : 'auto' });
  }, []);
  const choose = (id) => { setLastId(id); scrollToCard(id); };
  const step = (d) => { if (ranked.length) choose(ranked[(selIndex + d + ranked.length) % ranked.length].listing.id); };
  const onPin = (id) => { if (id === selId) open(id); else choose(id); };
  const onStripScroll = () => {
    if (Date.now() < lockUntil.current) return;
    clearTimeout(scrollTimer.current);
    scrollTimer.current = setTimeout(() => {
      const box = stripRef.current;
      if (!box) return;
      const mid = box.scrollLeft + box.clientWidth / 2;
      let best = null; let bd = Infinity;
      box.querySelectorAll('li').forEach((li) => { const d = Math.abs(li.offsetLeft + li.clientWidth / 2 - mid); if (d < bd) { bd = d; best = li; } });
      if (best && best.dataset.id !== selId) setLastId(best.dataset.id);
    }, 120);
  };
  const firstCard = ranked[0]?.listing.id;
  useEffect(() => { if (tab === 'matches' && !list.on && firstCard) scrollToCard(selId || firstCard, false); }, [tab, list.on, firstCard]); // eslint-disable-line react-hooks/exhaustive-deps
  const askLand = (text) => {
    if (/\$|\bacres?\b|\bac\b/i.test(text) && !wantsAssistant(text)) setSheet({ type: 'listing', paste: text });
    else if (wantsAssistant(text)) return false; // a question: Ask Hive reads your places
    else window.dispatchEvent(new CustomEvent(ASK_EVENT, { detail: { app: 'land', text } }));
  };

  const pickPreset = async (preset) => {
    const id = await send('POST', { what: 'search', name: preset.name, criteria: preset.criteria }, `Started “${preset.name}”. Change any rule under Wish list.`);
    if (id && id !== true) { setPick(id); store.set(PICK_KEY, id); }
  };

  const pickList = (id) => { setPick(id); store.set(PICK_KEY, id); };
  const sheetProps = {
    send, enrich, anchors, searches, search, setPick: pickList, refreshAll,
    onMade: (id) => { setSheet(null); if (id && id !== true) { setOpenId(id); enrich(id, true); } },
  };
  const empty = !state.loading && !state.error && !searches.length;
  const ready = signedIn && searches.length > 0;
  const showMap = ready && tab === 'matches' && !list.on;
  const counted = [['active', 'Active', counts.active], ['saved', 'Saved', counts.saved], ['toured', 'Toured', counts.toured], ['offer', 'Offer', counts.offer], ['passed', 'Passed', counts.passed]];
  const mustLine = (criteria || []).filter((c) => c.weight === 'must').map((c) => sayCriterion(c, anchors)).join(' · ');
  const offMap = ranked.filter((r) => !hasSpot(r.listing));
  const findable = offMap.filter((r) => r.listing.address).length;

  const sections = ready && (
    <div className="hs-tabs ld-sections" role="tablist" aria-label="Land">
      {TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{label}</button>)}
    </div>
  );
  const noteBar = note && <div className="ld-note" role="status"><span>{note}</span><button type="button" onClick={() => setNote(null)} aria-label="Dismiss"><X weight="bold" aria-hidden="true" /></button></div>;
  const hiddenFoot = hiddenIds.size > 0 && filter === 'active' && (
    <p className="ld-quiet ld-foot">
      {showHidden ? `Showing ${hiddenIds.size} that miss` : `${hiddenIds.size} hidden because they miss`} a must in “{search?.name}”.{' '}
      <button type="button" className="ld-link" onClick={() => setShowHidden((v) => !v)}>{showHidden ? 'Hide them' : 'Show them'}</button>
    </p>
  );

  return (
    <div className="ld">
      <AppShell app="land" onHome={onHome} className={`ld-shell${showMap ? ' is-map' : ''}`}
        list={ready && tab === 'matches' ? { ...list, objectLabel: 'Map' } : undefined}
        ask={{ placeholder: 'Paste a listing, or ask about land', onAsk: askLand, assist: true }}
        fab={ready ? { icon: Plus, label: 'Add a place', onClick: () => setSheet({ type: 'listing' }) } : undefined}>
        {showMap ? (
          <div className="ld-mapview">
            <LandMap rows={ranked} anchors={anchors} criteria={criteria} listings={listings} selectedId={selId} onOpen={onPin} padBottom={ranked.length ? 176 : 0} padTop={200} />
            <div className="ld-map-top">
              {sections}
              <div className="ld-head">
                {searches.length > 1 && (
                  <div className="ld-wls" role="radiogroup" aria-label="Wish list">
                    {searches.map((x) => <button key={x.id} type="button" role="radio" aria-checked={x.id === search?.id} className="ld-wl" onClick={() => pickList(x.id)}>{x.name}</button>)}
                  </div>
                )}
                <h2 className="ld-hl">{fitCount ? `${fitCount} ${fitCount === 1 ? 'place fits' : 'places fit'}` : ranked.length ? 'Nothing fits yet' : 'No places yet'}</h2>
                <p className="ld-sub">{mustLine || (search?.name ? `Wish list: ${search.name}` : '')}</p>
                <div className="ld-hrow">
                  <button type="button" className="ld-must" aria-expanded={rulesOpen} onClick={() => setRulesOpen((v) => !v)}>
                    <Sliders weight="bold" aria-hidden="true" />Change the rules<CaretRight weight="bold" className="ld-car" aria-hidden="true" />
                  </button>
                  {hiddenIds.size > 0 && filter === 'active' && (
                    <button type="button" className="ld-must is-quiet" aria-pressed={showHidden} onClick={() => setShowHidden((v) => !v)}>
                      {showHidden ? `Hide the ${hiddenIds.size} that miss` : `${hiddenIds.size} hidden by your rules. Show them`}
                    </button>
                  )}
                </div>
                {rulesOpen && (
                  <div className="ld-rules" role="group" aria-label="Rules and filters">
                    <p className="ld-rh">Musts. Tap one to change it.</p>
                    <div className="ld-rchips">
                      {(criteria || []).map((c, i) => ({ c, i })).filter(({ c }) => c.weight === 'must').map(({ c, i }) => (
                        <button key={`${c.field}-${i}`} type="button" className="ld-must" onClick={() => setSheet({ type: 'rule', search, index: i })} aria-label={`Must: ${sayCriterion(c, anchors)}. Edit it`}>{sayCriterion(c, anchors)}</button>
                      ))}
                      {!(criteria || []).some((c) => c.weight === 'must') && <span className="ld-quiet">No musts yet.</span>}
                    </div>
                    <p className="ld-rh">Show</p>
                    <div className="ld-rchips">
                      {counted.map(([v, l, n]) => <button key={v} type="button" className="ld-must" aria-pressed={filter === v} onClick={() => setFilter(v)}>{l} ({n})</button>)}
                    </div>
                    <button type="button" className="ld-link" onClick={() => setTab('wish')}>Edit the whole wish list</button>
                  </div>
                )}
              </div>
              {noteBar}
            </div>
            {!listings.length && (
              <div className="ld-map-empty">
                <h2>Add the first place</h2>
                <p>Paste the text of a listing and Claude reads the acres, price, barns and the rest; you check it before it saves. Or type one in by hand.</p>
                <button type="button" className="ld-btn is-primary" onClick={() => setSheet({ type: 'listing' })}><Plus weight="bold" aria-hidden="true" />Add a place</button>
              </div>
            )}
            {listings.length > 0 && !ranked.length && (
              <div className="ld-map-empty is-small"><p>{filter === 'active' ? 'Nothing active. Add a place, or pick Passed to bring one back.' : `Nothing marked ${filter}.`}</p></div>
            )}
            {ranked.length > 0 && (
              <div className="ld-strip-wrap">
                {offMap.length > 0 && (
                  <p className="ld-offmap">
                    {offMap.length} not on the map yet.{' '}
                    {findable > 0 && <button type="button" className="ld-link" onClick={refreshAll}>Find {findable === 1 ? 'it' : 'them'}</button>}
                  </p>
                )}
                <div className="ld-nav">
                  <button type="button" className="ld-nb" onClick={() => step(-1)} aria-label="Previous place"><CaretLeft weight="bold" aria-hidden="true" /></button>
                  <span className="ld-cnt" aria-live="polite">{selIndex + 1} of {ranked.length}</span>
                  <button type="button" className="ld-nb" onClick={() => step(1)} aria-label="Next place"><CaretRight weight="bold" aria-hidden="true" /></button>
                </div>
                <ul className="ld-strip" ref={stripRef} onScroll={onStripScroll} aria-label="Places, best match first">
                  {ranked.map((r) => <li key={r.listing.id} data-id={r.listing.id}><Peek r={r} anchors={anchors} on={selId === r.listing.id} onOpen={() => open(r.listing.id)} /></li>)}
                </ul>
              </div>
            )}
          </div>
        ) : (
          <div className="ld-page">
            {!signedIn && <div className="ld-empty"><h2>Sign in to Hive to search</h2><p>Land is private to you, so Hive needs to know it’s you.</p></div>}
            {signedIn && (
              <>
                {sections}
                {noteBar}
                {state.error && !listings.length && !searches.length && <div className="ld-empty"><h2>Land couldn’t load</h2><p>{state.error}</p><button type="button" className="ld-btn" onClick={load}><ArrowsClockwise weight="bold" aria-hidden="true" />Try again</button></div>}
                {state.loading && !searches.length && !state.error && <p className="ld-quiet">Loading…</p>}

                {empty && (
                  <section className="ld-start" aria-labelledby="ld-start-h">
                    <h2 id="ld-start-h">What are you looking for?</h2>
                    <p>Pick a starting point. Every rule is yours to change, add or remove afterward, and Land ranks what you find against them.</p>
                    <ul className="ld-presets">
                      {PRESETS.map((p) => (
                        <li key={p.id}>
                          <button type="button" className="ld-preset" onClick={() => pickPreset(p)}>
                            <strong>{p.name}</strong><span>{p.blurb}</span>
                            <small>{p.criteria.length ? `${p.criteria.length} rules to start` : 'No rules yet'}</small>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {ready && tab === 'matches' && (
                  <>
                    <div className="ld-chips" role="group" aria-label="Show">
                      {counted.map(([v, l, n]) => (
                        <button key={v} type="button" className="ld-chip" aria-pressed={filter === v} onClick={() => setFilter(v)}>{l}<b>{n}</b></button>
                      ))}
                    </div>
                    {!listings.length && (
                      <div className="ld-empty">
                        <h2>Add the first place</h2>
                        <p>Copy the text of a listing and paste it in: Claude reads the acres, price, barns and the rest, and you check it before it saves. Or type one in by hand.</p>
                        <button type="button" className="ld-btn is-primary" onClick={() => setSheet({ type: 'listing' })}><Plus weight="bold" aria-hidden="true" />Add a place</button>
                      </div>
                    )}
                    {listings.length > 0 && !ranked.length && <p className="ld-quiet">{filter === 'active' ? 'Nothing active. Add a place, or open Passed to bring one back.' : `Nothing marked ${filter}.`}</p>}
                    <ul className="ld-list">
                      {ranked.map((r) => <li key={r.listing.id}><Card r={r} anchors={anchors} onOpen={() => open(r.listing.id)} /></li>)}
                    </ul>
                    {hiddenFoot}
                    {listings.length > 0 && <p className="ld-quiet ld-foot">Ranked against “{search?.name}”. A fact nobody has given counts for half, and shows as a question to ask. Places that miss a must are hidden.</p>}
                  </>
                )}

                {ready && tab === 'wish' && <Wish searches={searches} search={search} anchors={anchors} setSheet={setSheet} setPick={pickList} />}
                {ready && tab === 'finding' && <Finding searches={searches} feeds={state.feeds || []} scan={state.scan} gmail={state.gmail || 0} send={send} load={load} setNote={setNote} />}
                {ready && tab === 'places' && <Places anchors={anchors} jobs={jobs} addJobs={addJobs} setSheet={setSheet} refreshAll={refreshAll} hasListings={listings.length > 0} />}
              </>
            )}
          </div>
        )}
        {listing && !sheet && (
          <PlaceSheet listing={listing} anchors={anchors} criteria={criteria} setSheet={setSheet} send={send} enrich={enrich} busyId={busyId}
            note={note} clearNote={() => setNote(null)} onClose={() => setOpenId(null)} />
        )}
        {sheet && <Sheets sheet={sheet} onClose={() => setSheet(null)} onGone={() => { setSheet(null); setOpenId(null); }} {...sheetProps} />}
      </AppShell>
    </div>
  );
}

/** A small card in the strip under the map. */
function Peek({ r, anchors, on, onOpen }) {
  const l = r.listing;
  const d = anchors.map((a) => ({ a, d: l.drive?.[a.id] })).find((x) => x.d);
  const bits = [l.price !== null && l.price !== undefined && money(l.price), l.acres !== null && l.acres !== undefined && `${Number(l.acres)} ac`, d && `${d.d.how === 'estimate' ? 'about ' : ''}${minutesLabel(d.d.minutes)} to ${d.a.label}`].filter(Boolean);
  return (
    <button type="button" className={`ld-peek${r.fit ? '' : ' is-miss'}${on ? ' is-on' : ''}`} onClick={onOpen}
      aria-label={`${l.title || l.address || 'Place'}, ${r.fit ? `${r.score} percent match` : 'misses a must'}${hasSpot(l) ? '' : ', not on the map yet'}`}>
      <span className="ld-peek-score" style={{ '--p': r.fit ? r.score : 0, '--rc': scoreColor(r.score) }} aria-hidden="true"><span>{r.fit ? r.score : <X weight="bold" />}</span></span>
      <span className="ld-peek-text">
        <strong>{l.title || l.address || 'Untitled place'}</strong>
        <small>{bits.join(' · ') || (r.fit ? 'Few facts yet' : 'Misses a must')}</small>
        {!hasSpot(l) && <small className="ld-peek-off"><MapPin weight="bold" aria-hidden="true" />Not on the map yet</small>}
      </span>
    </button>
  );
}
/* ---------- the list ---------- */

function Verdict({ r }) {
  if (!r.fit) return <span className="ld-verdict is-miss"><WarningCircle weight="bold" aria-hidden="true" />Misses: {r.mustMiss.map((m) => FIELDS[m.field]?.label || 'a drive time').slice(0, 2).join(', ')}</span>;
  if (r.maybe) return <span className="ld-verdict is-maybe"><Question weight="bold" aria-hidden="true" />Could fit, ask {r.unknown.filter((u) => u.weight === 'must').length}</span>;
  return <span className="ld-verdict is-fit"><Check weight="bold" aria-hidden="true" />Fits every must</span>;
}

function DriveChips({ l, anchors }) {
  const rows = anchors.map((a) => ({ a, d: l.drive?.[a.id] })).filter((x) => x.d);
  if (!rows.length) return null;
  return (
    <span className="ld-drives">
      {rows.slice(0, 3).map(({ a, d }) => <span key={a.id} className="ld-drive"><Car weight="bold" aria-hidden="true" />{d.how === 'estimate' ? 'about ' : ''}{minutesLabel(d.minutes)} to {a.label}</span>)}
    </span>
  );
}

function Card({ r, anchors, onOpen }) {
  const l = r.listing;
  return (
    <button type="button" className={`ld-card${r.fit ? '' : ' is-miss'}${l.status === 'passed' ? ' is-passed' : ''}`} onClick={onOpen} aria-label={`${l.title || l.address || 'Place'}, ${r.fit ? `${r.score} percent match` : 'misses a must'}`}>
      <span className="ld-card-top">
        <span className="ld-card-name"><strong>{l.title || l.address || 'Untitled place'}</strong>{l.title && l.address && <small>{l.address}</small>}</span>
        {l.status !== 'new' && <span className="ld-status">{STATUSES.find(([v]) => v === l.status)?.[1]}</span>}
        {r.fit && <span className="ld-score" aria-hidden="true"><b>{r.score}</b><small>%</small></span>}
      </span>
      <span className="ld-facts">{headline(l).map((f) => <span key={f}>{f}</span>)}</span>
      <Verdict r={r} />
      <DriveChips l={l} anchors={anchors} />
    </button>
  );
}

/* ---------- one place ---------- */

const MARK = { met: ['is-met', Check, 'Yes'], miss: ['is-miss', X, 'No'], unknown: ['is-unknown', Question, 'Ask'] };

function PlaceSheet({ listing: l, anchors, criteria, setSheet, send, enrich, busyId, note, clearNote, onClose }) {
  const [tab, setTab] = useState('fit');
  const ev = useMemo(() => evaluate(l, criteria), [l, criteria]);
  const asks = questions(ev, anchors);
  const guessed = new Set(l.guessed || []);
  const facts = [
    ['Price', l.price !== null && money(l.price)], ['Land', l.acres !== null && `${Number(l.acres)} acres`], ['Open field', l.field_acres !== null && `${Number(l.field_acres)} acres`],
    ['Barns', l.barns !== null && String(l.barns)], ['House', [l.beds !== null && `${l.beds} bd`, l.baths !== null && `${Number(l.baths)} ba`, l.sqft !== null && `${l.sqft.toLocaleString?.('en-US') ?? l.sqft} sq ft`].filter(Boolean).join(' · ')],
    ['Built', l.year_built !== null && String(l.year_built)], ['Condition', l.condition !== null && CONDITIONS.find(([n]) => n === l.condition)?.[1]],
    ['Homes within a mile', l.neighbors !== null && `${l.neighbors}${guessed.has('neighbors') ? ' (from the map; may undercount)' : ''}`],
    ['Flood zone', l.flood !== null && `${l.flood ? 'Yes' : 'No'}${guessed.has('flood') ? ' (from FEMA maps)' : ''}`],
  ].filter(([, v]) => v);
  const fmtWhere = [l.county && `${l.county} County`, l.state].filter(Boolean).join(', ');
  const status = [l.price !== null && l.price !== undefined && money(l.price), l.acres !== null && l.acres !== undefined && `${Number(l.acres)} acres`, l.status !== 'new' && STATUSES.find(([v]) => v === l.status)?.[1]].filter(Boolean).join(' · ');
  const tabs = [{ key: 'fit', label: 'Fit' }, { key: 'facts', label: 'Facts' }, { key: 'notes', label: 'Notes' }];
  const busy = busyId === l.id;
  return (
    <DetailSheet app="land" title={l.title || l.address || 'Place'} status={status || null} tabs={tabs} tab={tab} onTab={setTab} onClose={onClose}
      actions={(
        <>
          <button type="button" className="hs-btn" onClick={() => setSheet({ type: 'listing', listing: l })}><PencilSimple weight="bold" aria-hidden="true" />Edit</button>
          {l.url && <a className="hs-btn quiet" href={l.url} target="_blank" rel="noreferrer noopener"><ArrowSquareOut weight="bold" aria-hidden="true" />Open listing</a>}
          <button type="button" className="hs-btn quiet" disabled={busy} onClick={() => enrich(l.id, true)}><ArrowsClockwise weight="bold" className={busy ? 'is-spin' : ''} aria-hidden="true" />{busy ? 'Checking maps…' : 'Update from maps'}</button>
        </>
      )}>
      <div className="ld-in-sheet">
        {note && <div className="ld-note" role="status"><span>{note}</span><button type="button" onClick={clearNote} aria-label="Dismiss"><X weight="bold" aria-hidden="true" /></button></div>}
        {tab === 'fit' && (
          <>
            <div className="ld-hero-top">
              <Verdict r={ev} />
              {ev.fit && <span className="ld-score is-big" aria-label={`${ev.score} percent match`}><b>{ev.score}</b><small>% match</small></span>}
            </div>
            <div className="ld-seg" role="radiogroup" aria-label="Where it stands">
              {STATUSES.map(([v, label]) => <button key={v} type="button" role="radio" aria-checked={l.status === v} className={l.status === v ? 'is-on' : ''} onClick={() => l.status !== v && send('PATCH', { what: 'listing', id: l.id, status: v }, v === 'passed' ? 'Passed. It moved to the Passed list.' : null)}>{label}</button>)}
            </div>
            <Module title="Against your wish list">
              {!ev.rows.length && <p className="ld-quiet ld-pad">Your wish list has no rules yet. Add some under Wish list and each one shows here.</p>}
              <ul className="ld-plain">
                {ev.rows.map((r, i) => {
                  const [cls, Icon, word] = MARK[r.state];
                  return (
                    <li key={`${r.field}-${i}`} className={`ld-rule ${cls}`}>
                      <span className="ld-mark" aria-hidden="true"><Icon weight="bold" /></span>
                      <span><strong>{sayCriterion(r, anchors)}</strong><small>{WEIGHTS.find(([v]) => v === r.weight)?.[1]}{r.state === 'miss' && r.actual !== null && typeof r.actual !== 'boolean' ? ` · this one: ${isDriveField(r.field) ? minutesLabel(r.actual) : FIELDS[r.field]?.kind === 'money' ? money(r.actual) : r.actual}` : ''}</small></span>
                      <span className="ld-sr">{word}</span>
                    </li>
                  );
                })}
              </ul>
            </Module>
            {asks.length > 0 && (
              <Module title="Ask the seller">
                <ul className="ld-asks">{asks.map((q) => <li key={q}>{q}</li>)}</ul>
              </Module>
            )}
          </>
        )}
        {tab === 'facts' && (
          <>
            {(l.address || fmtWhere) && <p className="ld-where"><MapPin weight="bold" aria-hidden="true" />{[l.address, fmtWhere].filter(Boolean).join(' · ')}</p>}
            {anchors.length > 0 && (
              <Module title="How far">
                <ul className="ld-plain">
                  {anchors.map((a) => {
                    const d = l.drive?.[a.id];
                    return (
                      <li key={a.id} className="ld-line"><Car weight="bold" aria-hidden="true" />
                        <span><strong>{a.label}</strong><small>{KIND_LABEL[a.kind]}</small></span>
                        <span className="ld-num">{d ? `${d.how === 'estimate' ? 'about ' : ''}${minutesLabel(d.minutes)} · ${d.miles} mi` : a.lat === null ? 'Needs an address' : l.lat === null && !l.address ? 'Needs an address' : 'Not checked'}</span>
                      </li>
                    );
                  })}
                </ul>
              </Module>
            )}
            {Object.values(l.drive || {}).some((d) => d.how === 'estimate') && <p className="ld-quiet">“About” means a straight-line guess, because the road service didn’t answer. Update from maps to try again.</p>}
            <Module title="What you know">
              {facts.length ? <dl className="ld-dl">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> : <p className="ld-quiet ld-pad">No facts yet. Edit to add them, or Update from maps.</p>}
            </Module>
            {l.restrictions && <p className="ld-quiet"><strong>Limits: </strong>{l.restrictions}</p>}
          </>
        )}
        {tab === 'notes' && (
          l.notes
            ? <Module title="Notes"><p className="ld-notes ld-pad">{l.notes}</p></Module>
            : <p className="ld-quiet">No notes yet. Tap Edit to write some.</p>
        )}
      </div>
    </DetailSheet>
  );
}

/* ---------- wish list ---------- */

function Wish({ searches, search, anchors, setSheet, setPick }) {
  const groups = WEIGHTS.map(([w, label]) => [w, label, (search?.criteria || []).map((c, i) => ({ c, i })).filter(({ c }) => c.weight === w)]);
  return (
    <section className="ld-wish" aria-label="Wish list">
      {searches.length > 1 && (
        <label className="ld-field">Wish list
          <select value={search?.id} onChange={(e) => setPick(e.target.value)}>{searches.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        </label>
      )}
      <div className="ld-row-actions">
        <button type="button" className="ld-btn is-primary" onClick={() => setSheet({ type: 'rule', search })}><Plus weight="bold" aria-hidden="true" />Add a rule</button>
        <button type="button" className="ld-btn" onClick={() => setSheet({ type: 'search', search })}><Sliders weight="bold" aria-hidden="true" />Manage lists</button>
      </div>
      {!search?.criteria?.length && <p className="ld-quiet">No rules yet, so everything fits. Add what matters: size, a barn, how far from work.</p>}
      {groups.map(([w, label, rows]) => rows.length > 0 && (
        <div key={w}>
          <h2 className="ld-h">{label}</h2>
          <ul className="ld-plain">
            {rows.map(({ c, i }) => (
              <li key={`${c.field}-${i}`}>
                <button type="button" className="ld-line" onClick={() => setSheet({ type: 'rule', search, index: i })} aria-label={`Edit rule: ${sayCriterion(c, anchors)}`}>
                  <span className={`ld-pip is-${w}`} aria-hidden="true" />
                  <span><strong>{sayCriterion(c, anchors)}</strong></span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <p className="ld-quiet">A <b>must</b> that a place misses moves it to the bottom with the reason. <b>Important</b> and <b>nice</b> rules raise or lower its match. A fact nobody has given never fails a must; it shows as a question to ask.</p>
    </section>
  );
}

/* ---------- finding ---------- */

const CANT = [
  ['Zillow, Trulia', 'Their terms forbid automated access, so Hive will not crawl them. Their saved-search emails are fine.'],
  ['LandSearch', 'Their terms say no robots or scrapers. Use their email alerts.'],
  ['LandWatch, Land.com, Lands of America', 'They turn away automated requests. Use their saved searches and email alerts.'],
  ['Redfin, Realtor.com', 'No open feed for outside apps. Their saved-search emails work.'],
  ['MLS and county parcel records', 'MLS needs a broker license, and counties each keep their own map system, so there is no one free source.'],
];

const BLM_URL = 'https://www.federalregister.gov/api/v1/documents.json?conditions[term]="notice of realty action" "competitive sale"&conditions[agencies][]=land-management-bureau&conditions[type][]=NOTICE&order=newest&per_page=30&fields[]=title&fields[]=html_url&fields[]=abstract&fields[]=publication_date';
const UC_URL = 'https://www.unitedcountry.com/sitemap.xml';
const OPEN_SOURCES = [
  ['Federal land sales (BLM)', 'Public land the Bureau of Land Management offers at auction, from the government’s open Federal Register. Mostly the West.', BLM_URL],
  ['United Country listings', 'Farms, ranches and land from United Country, a broker network whose site allows automated reading. Land reads only new ones, slowly, from every state; ones that miss a must go straight to Passed.', UC_URL],
];

function Finding({ searches, feeds, scan, gmail, send, load, setNote }) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);
  const running = scan?.status === 'running';

  // While a look is running, check back every few seconds so the result shows up.
  useEffect(() => {
    if (!running) return undefined;
    const t = setInterval(load, 6000);
    return () => clearInterval(t);
  }, [running, load]);

  const look = async () => {
    setBusy(true);
    const r = await callApi('/api/land/scan', { method: 'POST', body: {} });
    if (!live.current) return;
    setBusy(false);
    if (!r.ok) { setNote(r.data?.error || 'Couldn’t start. Try again.'); return; }
    setNote(r.data?.busy ? 'A look is already running.' : 'Looking now. This takes a minute or two.');
    load();
  };
  const addFeed = async (e) => {
    e.preventDefault();
    if (!url.trim()) return;
    const ok = await send('POST', { what: 'feed', url: url.trim() }, 'Feed added. Land reads it on the next look.');
    if (ok && live.current) setUrl('');
  };
  const when = (t) => (t ? new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
  const res = scan?.result || {};

  return (
    <section className="ld-find" aria-label="Finding places">
      <p className="ld-quiet">Land can look for you. Each morning it reads the listing-alert emails in your Gmail and any feeds below, scores every new place against your wish list, and pings you about the good ones.</p>

      <div className="ld-card-plain">
        <h2 className="ld-h">Alert emails</h2>
        {gmail > 0
          ? <p>Gmail is linked. Land reads alerts from the last week and every day after.</p>
          : <p>Link a Gmail account in Finances first, so Land can read your alerts.</p>}
        <p className="ld-quiet">On Zillow, Redfin, Realtor.com, LandWatch, Land.com, Lands of America or LandSearch, save a search with your acreage, price and area, and turn on email alerts. Each alert becomes a place here.</p>
      </div>

      <div className="ld-card-plain">
        <h2 className="ld-h">Look now</h2>
        <div className="ld-row-actions">
          <button type="button" className="ld-btn is-primary" onClick={look} disabled={busy || running} aria-describedby="ld-look-why">
            <Binoculars weight="bold" aria-hidden="true" />{running ? 'Looking…' : 'Look now'}
          </button>
        </div>
        <p id="ld-look-why" className="ld-quiet">
          {running && 'Reading your alerts and feeds. This page updates when it’s done.'}
          {!running && !scan && 'Not run yet.'}
          {!running && scan?.status === 'done' && `Last look ${when(scan.finished_at)}: ${res.fresh || 0} new ${res.fresh === 1 ? 'place' : 'places'} from ${res.emails || 0} emails and ${res.feedItems || 0} feed items. ${res.matches || 0} fit${res.matches === 1 ? 's' : ''} your wish list${res.notified ? `, ${res.notified} pinged` : ''}.`}
          {!running && scan?.status === 'failed' && `Last look ${when(scan.finished_at)} didn’t finish: ${scan.error || 'unknown problem'}.`}
        </p>
      </div>

      <div className="ld-card-plain">
        <h2 className="ld-h">Every morning</h2>
        {!searches.length && <p className="ld-quiet">Start a wish list first.</p>}
        <ul className="ld-plain">
          {searches.map((s) => (
            <li key={s.id} className="ld-watch">
              <label className="ld-check">
                <input type="checkbox" checked={!!s.watch} onChange={(e) => send('PATCH', { what: 'search', id: s.id, watch: e.target.checked }, e.target.checked ? `Land will check every morning for “${s.name}”.` : 'Stopped checking.')} />
                <span><strong>{s.name}</strong><small>Check every morning and ping me</small></span>
              </label>
              {s.watch && (
                <label className="ld-field">Ping me at a match of
                  <select value={s.notify_min ?? 60} onChange={(e) => send('PATCH', { what: 'search', id: s.id, notify_min: Number(e.target.value) })}>
                    {[[40, '40% or more'], [60, '60% or more'], [80, '80% or more']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </label>
              )}
            </li>
          ))}
        </ul>
        <p className="ld-quiet">A place that misses a must is never pinged, and goes straight to Passed.</p>
      </div>

      <div className="ld-card-plain">
        <h2 className="ld-h">Feeds</h2>
        <p className="ld-quiet">An RSS or Atom link some sites give for a saved search, a county auction page, or a land broker’s blog.</p>
        <ul className="ld-plain">
          {feeds.map((f) => (
            <li key={f.id} className="ld-line">
              <span><strong>{f.label || f.url}</strong><small>{f.last_error ? `Problem: ${f.last_error}` : f.last_ok ? `Read ${when(f.last_ok)}` : 'Not read yet'}</small></span>
              <button type="button" className="ld-icon" aria-label={`Remove ${f.label || f.url}`} onClick={() => send('DELETE', { what: 'feed', id: f.id }, 'Feed removed.')}><Trash weight="bold" aria-hidden="true" /></button>
            </li>
          ))}
        </ul>
        {OPEN_SOURCES.filter(([, , u]) => !feeds.some((f) => f.url === u)).map(([name, why, u]) => (
          <div key={name} className="ld-open">
            <span><strong>{name}</strong><small>{why}</small></span>
            <button type="button" className="ld-btn" onClick={() => send('POST', { what: 'feed', url: u, label: name }, `${name} added. Land reads it on the next look.`)}><Plus weight="bold" aria-hidden="true" />Add</button>
          </div>
        ))}
        <form className="ld-feedform" onSubmit={addFeed}>
          <label className="ld-field">Feed link
            <input type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" />
          </label>
          <button type="submit" className="ld-btn" disabled={!url.trim()} aria-describedby={!url.trim() ? 'ld-feed-why' : undefined}><Plus weight="bold" aria-hidden="true" />Add feed</button>
          {!url.trim() && <span id="ld-feed-why" className="ld-why">Paste a link to add it.</span>}
        </form>
      </div>

      <details className="ld-cant">
        <summary>Sites Land can’t crawl, and why</summary>
        <ul className="ld-plain">
          {CANT.map(([n, why]) => <li key={n}><strong>{n}</strong><span>{why}</span></li>)}
        </ul>
        <p className="ld-quiet">You can still paste any listing’s text under Matches and Land reads it for you.</p>
      </details>
    </section>
  );
}

/* ---------- places ---------- */

function Places({ anchors, jobs, addJobs, setSheet, refreshAll, hasListings }) {
  return (
    <section aria-label="Places to be near">
      <p className="ld-quiet">Add where you work, or where a job you want is. Every place you save shows its drive time, and you can make “within 30 minutes of work” a rule.</p>
      <div className="ld-row-actions">
        <button type="button" className="ld-btn is-primary" onClick={() => setSheet({ type: 'anchor' })}><Plus weight="bold" aria-hidden="true" />Add a place</button>
        {anchors.length > 0 && hasListings && <button type="button" className="ld-btn" onClick={refreshAll}><ArrowsClockwise weight="bold" aria-hidden="true" />Update all drive times</button>}
      </div>
      {!anchors.length && !jobs.length && <p className="ld-quiet">None yet.</p>}
      {jobs.length > 0 && (
        <div className="ld-jobs">
          <h2 className="ld-h">From Job Search</h2>
          <p className="ld-quiet">Roles you’re interested in or applying for. Add the ones you want to live near and every listing shows its drive time to them.</p>
          <ul className="ld-plain">
            {jobs.map((j) => (
              <li key={j.id} className="ld-line"><MapPin weight="bold" aria-hidden="true" />
                <span><strong>{j.company}: {j.title}</strong><small>{j.location} · {JOB_STAGE[j.stage] || j.stage}</small></span>
                <button type="button" className="ld-btn" onClick={() => addJobs([j])} aria-label={`Add ${j.company} as a place`}>Add</button>
              </li>
            ))}
          </ul>
          {jobs.length > 1 && <button type="button" className="ld-btn is-primary" onClick={() => addJobs(jobs)}><Plus weight="bold" aria-hidden="true" />Add all {jobs.length}</button>}
        </div>
      )}
      {anchors.length > 0 && <h2 className="ld-h">Your places</h2>}
      <ul className="ld-plain">
        {anchors.map((a) => (
          <li key={a.id}>
            <button type="button" className="ld-line" onClick={() => setSheet({ type: 'anchor', anchor: a })}>
              <MapPin weight="bold" aria-hidden="true" />
              <span><strong>{a.label}</strong><small>{[KIND_LABEL[a.kind], a.address || 'No address yet'].join(' · ')}</small></span>
              <span className="ld-num">{a.lat !== null ? 'On the map' : a.address ? 'Finding…' : 'Needs address'}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ---------- sheets ---------- */

function Sheets({ sheet, onClose, ...rest }) {
  const Form = { listing: ListingForm, rule: RuleForm, anchor: AnchorForm, search: SearchForm }[sheet.type];
  const title = { listing: sheet.listing ? 'Edit place' : 'Add a place', rule: 'Rule', anchor: 'Place to be near', search: 'Wish lists' }[sheet.type];
  return (
    <div className="ld-scrim" onClick={onClose}>
      <div className="ld-sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <Form sheet={sheet} onClose={onClose} {...rest} />
      </div>
    </div>
  );
}

function useForm(initial) {
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sure, setSure] = useState(false);
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  return { form, setForm, set, busy, setBusy, err, setErr, sure, setSure, live };
}

function SheetHead({ title, onClose }) {
  return <header><h2>{title}</h2><button type="button" onClick={onClose} aria-label="Close"><X weight="bold" aria-hidden="true" /></button></header>;
}

function Tri({ label, value, onChange }) {
  return (
    <fieldset className="ld-tri"><legend>{label}</legend>
      <span className="ld-seg is-small" role="radiogroup" aria-label={label}>
        {TRI.map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? 'is-on' : ''} onClick={() => onChange(v)}>{l}</button>)}
      </span>
    </fieldset>
  );
}

function ListingForm({ sheet, onClose, send, onGone, onMade }) {
  const l = sheet.listing;
  const f = useForm(formOf(l));
  const { form, set, setForm, busy, setBusy, err, setErr, sure, setSure, live } = f;
  const [mode, setMode] = useState(l ? 'hand' : 'paste');
  const [paste, setPaste] = useState(sheet.paste || '');
  const [reading, setReading] = useState(false);
  const [read, setRead] = useState(false);

  const readIt = async () => {
    setReading(true); setErr('');
    const r = await callApi('/api/land/read', { method: 'POST', body: { text: paste } });
    if (!live.current) return;
    setReading(false);
    if (!r.ok) { setErr(r.data?.error || 'Couldn’t read that. Try again, or fill it in by hand.'); return; }
    const d = r.data.listing;
    setForm((x) => ({ ...x, ...Object.fromEntries(Object.entries(d).filter(([, v]) => v !== null && v !== '').map(([k, v]) => [k, typeof v === 'boolean' ? triOf(v) : String(v)])), source: 'paste' }));
    setRead(true); setMode('hand');
  };
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    const body = { what: 'listing', ...bodyOf(form) };
    if (l) {
      const ok = await send('PATCH', { ...body, id: l.id }, 'Saved.');
      if (!live.current) return;
      setBusy(false);
      if (ok) onClose(); else setErr('Couldn’t save that. Check the numbers and try again.');
      return;
    }
    const id = await send('POST', body, 'Saved. Checking public maps…');
    if (!live.current) return;
    setBusy(false);
    if (id) onMade(id); else setErr('Couldn’t save that. Give it a name, address or link, and check the numbers.');
  };
  const del = async () => { setBusy(true); const ok = await send('DELETE', { what: 'listing', id: l.id }, 'Deleted.'); if (live.current) { setBusy(false); if (ok) onGone(); } };

  return (
    <form onSubmit={submit}>
      <SheetHead title={l ? 'Edit place' : 'Add a place'} onClose={onClose} />
      {!l && (
        <div className="ld-seg" role="radiogroup" aria-label="How to add it">
          {[['paste', 'Paste listing'], ['hand', 'Type it in']].map(([v, label]) => <button key={v} type="button" role="radio" aria-checked={mode === v} className={mode === v ? 'is-on' : ''} onClick={() => setMode(v)}>{label}</button>)}
        </div>
      )}
      {mode === 'paste' && !l && (
        <>
          <label className="ld-field">Listing text
            <textarea value={paste} onChange={(e) => setPaste(e.target.value)} rows={8} placeholder="Open the listing, select all, copy, and paste it here." />
          </label>
          <p className="ld-quiet">Hive doesn’t pull from listing sites (their terms forbid it), so you paste what you see. Claude reads it and you check the result before it saves.</p>
          {err && <p className="ld-err" role="alert">{err}</p>}
          <footer><button type="button" className="ld-btn is-primary" disabled={reading || paste.trim().length < 20} onClick={readIt}>{reading ? 'Reading…' : 'Read it'}</button></footer>
        </>
      )}
      {(mode === 'hand' || l) && (
        <>
          {read && <p className="ld-read" role="status">Claude filled in what the text said. Check it, and leave anything it missed blank or “Not sure”.</p>}
          {FORM.map(([group, fields]) => (
            <fieldset key={group} className="ld-group"><legend>{group}</legend>
              <div className="ld-grid">
                {fields.map(([k, label, type, ph]) => (
                  <label key={k} className={`ld-field${k === 'title' || k === 'address' || k === 'url' ? ' is-wide' : ''}`}>{label}
                    <input type={type} inputMode={type === 'number' ? 'decimal' : undefined} step={type === 'number' ? 'any' : undefined} value={form[k]} onChange={set(k)} placeholder={ph || undefined} autoComplete="off" />
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
          <fieldset className="ld-group"><legend>Barns and condition</legend>
            <div className="ld-grid">
              <label className="ld-field">Barns<input type="number" inputMode="numeric" min="0" value={form.barns} onChange={set('barns')} /></label>
              <label className="ld-field">House condition
                <select value={form.condition} onChange={set('condition')}><option value="">Not sure</option>{CONDITIONS.map(([n, label]) => <option key={n} value={n}>{label}</option>)}</select>
              </label>
              <label className="ld-field">Homes within a mile<input type="number" inputMode="numeric" min="0" value={form.neighbors} onChange={set('neighbors')} placeholder="Filled in from maps" /></label>
            </div>
          </fieldset>
          <fieldset className="ld-group"><legend>Yes or no</legend>
            {YESNO.map(([k, label]) => <Tri key={k} label={label} value={form[k]} onChange={(v) => setForm((x) => ({ ...x, [k]: v }))} />)}
            <label className="ld-field">What the limits are (optional)<input value={form.restrictions} onChange={set('restrictions')} maxLength={1000} placeholder="No more than 2 horses, no livestock…" /></label>
          </fieldset>
          <label className="ld-field">Notes<textarea value={form.notes} onChange={set('notes')} rows={3} maxLength={4000} placeholder="What you saw, what you asked, what they said." /></label>
          {err && <p className="ld-err" role="alert">{err}</p>}
          <footer>
            {l && (sure
              ? <><button type="button" className="ld-btn" onClick={() => setSure(false)}>Keep</button><button type="button" className="ld-btn is-danger" disabled={busy} onClick={del}>Delete it</button></>
              : <button type="button" className="ld-btn" onClick={() => setSure(true)}><Trash weight="bold" aria-hidden="true" />Delete</button>)}
            <button type="submit" className="ld-btn is-primary" disabled={busy || !(form.title.trim() || form.address.trim() || form.url.trim())}>{busy ? 'Saving…' : 'Save'}</button>
          </footer>
        </>
      )}
    </form>
  );
}

function RuleForm({ sheet, onClose, send, anchors }) {
  const { search, index } = sheet;
  const cur = index !== undefined ? search.criteria[index] : null;
  const f = useForm({ field: cur?.field || 'acres', op: cur?.op || 'min', value: cur?.field === 'location' ? '' : (cur?.value ?? ''), weight: cur?.weight || 'important' });
  const [places, setPlaces] = useState(() => (cur?.field === 'location' && Array.isArray(cur.value) ? cur.value.flatMap(splitPlaces) : []));
  const [draft, setDraft] = useState('');
  const { form, set, setForm, busy, setBusy, err, setErr, live } = f;
  const isDrive = isDriveField(form.field);
  const def = FIELDS[form.field];
  const kind = isDrive ? 'drive' : def?.kind;
  const addPlace = () => {
    setPlaces((l) => {
      const out = [...l];
      for (const p of splitPlaces(draft.replace(/\s+/g, ' ').trim())) if (!out.some((x) => x.toLowerCase() === p.toLowerCase())) out.push(p);
      return out.slice(0, 12);
    });
    setDraft('');
  };
  const pickField = (e) => {
    const field = e.target.value;
    const d = FIELDS[field];
    setForm((x) => ({ ...x, field, op: isDriveField(field) ? 'max' : d.ops[0], value: d?.kind === 'bool' || isDriveField(field) && x.value === '' ? (isDriveField(field) ? 30 : '') : x.value }));
  };
  const save = async (next) => {
    setBusy(true); setErr('');
    const all = [...places];
    for (const p of splitPlaces(draft.replace(/\s+/g, ' ').trim())) if (!all.some((x) => x.toLowerCase() === p.toLowerCase())) all.push(p);
    const rule = kind === 'places' ? { field: 'location', op: 'in', value: all, weight: form.weight } : kind === 'bool' ? { field: form.field, op: form.op, weight: form.weight } : { field: form.field, op: isDrive ? 'max' : form.op, value: Number(form.value), weight: form.weight };
    const list = [...search.criteria];
    if (next === 'delete') list.splice(index, 1); else if (cur) list[index] = rule; else list.push(rule);
    const ok = await send('PATCH', { what: 'search', id: search.id, criteria: list }, next === 'delete' ? 'Rule removed.' : 'Saved.');
    if (!live.current) return;
    setBusy(false);
    if (ok) onClose(); else setErr('Couldn’t save that rule. Check the number.');
  };
  const valid = kind === 'bool' || (kind === 'places' && (places.length > 0 || draft.trim() !== '')) || (kind !== 'places' && form.value !== '' && Number.isFinite(Number(form.value)) && Number(form.value) >= 0);
  return (
    <form onSubmit={(e) => { e.preventDefault(); save(); }}>
      <SheetHead title={cur ? 'Edit rule' : 'Add a rule'} onClose={onClose} />
      <label className="ld-field">What to look at
        <select value={form.field} onChange={pickField}>
          {Object.entries(FIELDS).map(([k, d]) => <option key={k} value={k}>{d.label}</option>)}
          {anchors.map((a) => <option key={a.id} value={driveField(a.id)}>Drive time from {a.label}</option>)}
        </select>
      </label>
      {kind === 'places' ? (
        <div className="ld-places">
          <label className="ld-field" htmlFor="ld-place-in">Add a place
            <span className="ld-place-add">
              <input id="ld-place-in" type="text" value={draft} placeholder="Montana, Hill County, Dothan AL" onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addPlace(); } }} />
              <button type="button" className="ld-btn" onClick={addPlace} disabled={!draft.trim()}><Plus weight="bold" aria-hidden="true" />Add</button>
            </span>
          </label>
          {places.length > 0 && (
            <ul className="ld-chips-list" aria-label="Places">
              {places.map((p) => <li key={p}><span>{p}</span><button type="button" aria-label={`Remove ${p}`} onClick={() => setPlaces((l) => l.filter((x) => x !== p))}><X weight="bold" aria-hidden="true" /></button></li>)}
            </ul>
          )}
          <p className="ld-quiet">A place fits if it is in any of these. Use a state (Texas or TX), a county (Hill County), or a town and state (Dothan, AL).</p>
        </div>
      ) : kind === 'bool' ? (
        <div className="ld-seg" role="radiogroup" aria-label="Which answer">
          {def.ops.map((o) => <button key={o} type="button" role="radio" aria-checked={form.op === o} className={form.op === o ? 'is-on' : ''} onClick={() => setForm((x) => ({ ...x, op: o }))}>{o === 'yes' ? 'Has it' : 'Doesn’t have it'}</button>)}
        </div>
      ) : (
        <div className="ld-grid">
          {!isDrive && <label className="ld-field">At
            <select value={form.op} onChange={set('op')}><option value="min">least</option><option value="max">most</option></select></label>}
          <label className="ld-field">{isDrive ? 'Minutes or less' : kind === 'condition' ? 'Condition' : `Amount${def?.unit ? ` (${def.unit})` : ''}`}
            {kind === 'condition'
              ? <select value={form.value} onChange={set('value')}><option value="">Choose</option>{CONDITIONS.map(([n, label]) => <option key={n} value={n}>{label}</option>)}</select>
              : <input type="number" inputMode="decimal" min="0" step="any" value={form.value} onChange={set('value')} />}
          </label>
        </div>
      )}
      <div className="ld-seg" role="radiogroup" aria-label="How much it matters">
        {WEIGHTS.map(([v, label]) => <button key={v} type="button" role="radio" aria-checked={form.weight === v} className={form.weight === v ? 'is-on' : ''} onClick={() => setForm((x) => ({ ...x, weight: v }))}>{label}</button>)}
      </div>
      <p className="ld-quiet">{form.weight === 'must' ? 'A place that misses this drops to the bottom, with the reason shown.' : form.weight === 'important' ? 'Counts three times as much as a nice-to-have in the match.' : 'A small bonus in the match.'}</p>
      {err && <p className="ld-err" role="alert">{err}</p>}
      <footer>
        {cur && <button type="button" className="ld-btn" disabled={busy} onClick={() => save('delete')}><Trash weight="bold" aria-hidden="true" />Remove</button>}
        <button type="submit" className="ld-btn is-primary" disabled={busy || !valid}>{busy ? 'Saving…' : 'Save'}</button>
      </footer>
      {!valid && <p className="ld-why" id="ld-why-off">{kind === 'places' ? 'Add at least one place to save this rule.' : 'Enter a number to save this rule.'}</p>}
    </form>
  );
}

function AnchorForm({ sheet, onClose, send, refreshAll }) {
  const a = sheet.anchor;
  const f = useForm({ label: a?.label || '', kind: a?.kind || 'work', address: a?.address || '' });
  const { form, set, busy, setBusy, err, setErr, sure, setSure, live } = f;
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    const changedAddress = !a || a.address !== form.address;
    const body = { what: 'anchor', label: form.label, kind: form.kind, address: form.address, ...(changedAddress ? { lat: null, lng: null } : {}) };
    const ok = a ? await send('PATCH', { ...body, id: a.id }, 'Saved.') : await send('POST', body, 'Added. Finding it on the map…');
    if (!live.current) return;
    setBusy(false);
    if (!ok) { setErr('Couldn’t save that. Give it a name.'); return; }
    onClose();
    if (form.address && changedAddress) refreshAll();
  };
  const del = async () => { setBusy(true); const ok = await send('DELETE', { what: 'anchor', id: a.id }, 'Place removed, and its rules with it.'); if (live.current) { setBusy(false); if (ok) onClose(); } };
  return (
    <form onSubmit={submit}>
      <SheetHead title={a ? 'Edit place' : 'Add a place to be near'} onClose={onClose} />
      <label className="ld-field">Name<input value={form.label} onChange={set('label')} maxLength={80} autoFocus={!a} autoComplete="off" placeholder="My work, the vet, a job I want" /></label>
      <label className="ld-field">Address<input value={form.address} onChange={set('address')} maxLength={300} autoComplete="off" placeholder="Street, town, state" /></label>
      <div className="ld-seg" role="radiogroup" aria-label="What it is">
        {Object.entries(KIND_LABEL).map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={form.kind === v} className={form.kind === v ? 'is-on' : ''} onClick={() => f.setForm((x) => ({ ...x, kind: v }))}>{l}</button>)}
      </div>
      {err && <p className="ld-err" role="alert">{err}</p>}
      <footer>
        {a && (sure
          ? <><button type="button" className="ld-btn" onClick={() => setSure(false)}>Keep</button><button type="button" className="ld-btn is-danger" disabled={busy} onClick={del}>Remove it</button></>
          : <button type="button" className="ld-btn" onClick={() => setSure(true)}><Trash weight="bold" aria-hidden="true" />Remove</button>)}
        <button type="submit" className="ld-btn is-primary" disabled={busy || !form.label.trim()}>{busy ? 'Saving…' : 'Save'}</button>
      </footer>
    </form>
  );
}

function SearchForm({ sheet, onClose, send, searches, setPick }) {
  const cur = sheet.search;
  const f = useForm({ name: cur?.name || '' });
  const { form, set, busy, setBusy, err, setErr, sure, setSure, live } = f;
  const rename = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    const ok = await send('PATCH', { what: 'search', id: cur.id, name: form.name }, 'Renamed.');
    if (!live.current) return;
    setBusy(false);
    if (ok) onClose(); else setErr('Couldn’t rename it.');
  };
  const make = async (preset) => {
    setBusy(true);
    const id = await send('POST', { what: 'search', name: preset.name, criteria: preset.criteria }, `Started “${preset.name}”.`);
    if (!live.current) return;
    setBusy(false);
    if (id && id !== true) { setPick(id); onClose(); }
  };
  const del = async () => { setBusy(true); const ok = await send('PATCH', { what: 'search', id: cur.id, archived: true }, 'Wish list removed.'); if (live.current) { setBusy(false); if (ok) onClose(); } };
  return (
    <div className="ld-stack">
      <SheetHead title="Wish lists" onClose={onClose} />
      <form onSubmit={rename} className="ld-stack">
        <label className="ld-field">Name of this list<input value={form.name} onChange={set('name')} maxLength={80} autoComplete="off" /></label>
        <footer>
          {searches.length > 1 && (sure
            ? <><button type="button" className="ld-btn" onClick={() => setSure(false)}>Keep</button><button type="button" className="ld-btn is-danger" disabled={busy} onClick={del}>Remove it</button></>
            : <button type="button" className="ld-btn" onClick={() => setSure(true)}><Trash weight="bold" aria-hidden="true" />Remove</button>)}
          <button type="submit" className="ld-btn is-primary" disabled={busy || !form.name.trim() || form.name === cur?.name}>Rename</button>
        </footer>
      </form>
      <h3 className="ld-h">Start another list</h3>
      <ul className="ld-presets">
        {PRESETS.map((p) => <li key={p.id}><button type="button" className="ld-preset" disabled={busy} onClick={() => make(p)}><strong>{p.name}</strong><span>{p.blurb}</span></button></li>)}
      </ul>
      {err && <p className="ld-err" role="alert">{err}</p>}
    </div>
  );
}
