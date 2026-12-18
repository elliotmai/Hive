import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive, ArrowsClockwise, UploadSimple, CalendarBlank, Cake, CaretRight, Check, Gift, Heart, MagnifyingGlass, Note, PencilSimple, PhoneCall, Plus, Trash, X,
} from '@phosphor-icons/react';
import '@/styles/folks.css';
import { callApi } from '@/data/api';
import {
  SKY_ORBITS, dateName, dayLabel, daysBetween, filterPeople, gapLabel, initials, nextLine, nextOccurrence, reachOuts, skyFocus, skyLayout, todayIn, upcoming, whenLabel,
} from './folksModel';
import { AppShell, DetailSheet, Module, Row, ShellButton, useListView } from './shell';

/**
 * Folks: a private memory of the people who matter. Birthdays and other dates
 * with a heads-up before each, what they told you, gift ideas and what you
 * gave, and a gentle nudge when it has been a while. Everything is yours
 * alone (netlify/functions/folks.mjs). The whole view sits in [data-private]
 * (Hive.jsx), so usage tracking never names what's tapped here.
 */
const store = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage may be blocked */ } },
};
const CACHE_KEY = 'hive.folks.cache';
const SYNC_KEY = 'hive.folks.birthdaySync';
const SYNC_EVERY = 6 * 3600 * 1000;
const cacheRead = () => { try { return JSON.parse(store.get(CACHE_KEY) || 'null'); } catch { return null; } };
const tzNow = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Chicago'; } catch { return 'America/Chicago'; } };

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const REACH = [[0, 'Never'], [14, 'Every 2 weeks'], [30, 'Every month'], [60, 'Every 2 months'], [90, 'Every 3 months'], [180, 'Twice a year'], [365, 'Once a year']];
const NOTE_KINDS = [['told', 'Told me'], ['likes', 'Likes'], ['dislikes', 'Dislikes'], ['size', 'Size'], ['allergy', 'Allergy'], ['address', 'Address']];
const STATUS = [['idea', 'Idea'], ['bought', 'Bought'], ['given', 'Given']];
const TINTS = ['#c8532a', '#1f7fa6', '#6b4fa3', '#2c7a54', '#b0366b', '#4a6b8a'];
const tintOf = (name) => TINTS[[...String(name)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % TINTS.length];
const KIND_ICON = { birthday: Cake, anniversary: Heart, other: CalendarBlank };
const money = (p) => (p === null || p === undefined || p === '' ? '' : `$${Number(p).toFixed(Number(p) % 1 ? 2 : 0)}`);

function Avatar({ name, big = false }) {
  return <span className={`fk-av${big ? ' is-big' : ''}`} style={{ '--av': tintOf(name) }} aria-hidden="true">{initials(name)}</span>;
}

export function Folks({ onHome, signedIn }) {
  const [state, setState] = useState(() => { const c = cacheRead(); return c ? { loading: true, ...c } : { loading: true }; });
  const list = useListView('folks');
  const [query, setQuery] = useState('');
  const [archived, setArchived] = useState(false);
  const [focusId, setFocusId] = useState(null);
  const [open, setOpen] = useState(null); // { id, tab, edit } for the person sheet
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState(null);
  const search = useRef(null);
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);
  const tz = useMemo(tzNow, []);
  const today = todayIn(tz);

  const load = useCallback(async () => {
    const r = await callApi('/api/folks');
    if (!live.current) return;
    if (r.ok) {
      const { people, dates, notes, gifts } = r.data;
      setState({ loading: false, people, dates, notes, gifts });
      store.set(CACHE_KEY, JSON.stringify({ people, dates, notes, gifts }));
    } else setState((s) => ({ ...s, loading: false, error: r.data?.error || 'Folks couldn’t load. Try again.' }));
  }, []);
  useEffect(() => { if (signedIn) load(); }, [signedIn, load]);

  /** Birthdays on your calendars into Folks. Quiet on its own when opened (at most every 6 hours); the button always says what happened. */
  const [syncing, setSyncing] = useState(false);
  const syncBirthdays = useCallback(async (loud) => {
    setSyncing(true);
    const r = await callApi('/api/folks/sync', { method: 'POST', body: {} });
    if (!live.current) return;
    setSyncing(false);
    if (!r.ok) { if (loud) setNote(r.data?.error || 'Couldn’t read your calendars. Try again.'); return; }
    store.set(SYNC_KEY, String(Date.now()));
    const d = r.data;
    const added = d.addedPeople.length + d.addedDates.length;
    if (added) { await load(); setNote(`Added ${d.addedPeople.length ? `${d.addedPeople.length} new ${d.addedPeople.length === 1 ? 'person' : 'people'}` : ''}${d.addedPeople.length && d.addedDates.length ? ' and ' : ''}${d.addedDates.length ? `${d.addedDates.length} ${d.addedDates.length === 1 ? 'birthday' : 'birthdays'} for people you had` : ''} from your calendar.`); }
    else if (loud) setNote(d.problems?.length ? d.problems[0] : d.found ? 'Your calendar birthdays are all in Folks already.' : d.accounts ? 'No birthdays found on your calendars.' : 'Link a Google account in Settings to read birthdays from your calendar.');
  }, [load]);
  /** A contacts file (.vcf) exported from the iPhone or iCloud: its birthdays join Folks. */
  const importFile = useCallback(async (file) => {
    if (!file) return;
    setSyncing(true);
    const r = await callApi('/api/folks/import', { method: 'POST', body: { vcf: await file.text() } });
    if (!live.current) return;
    setSyncing(false);
    if (!r.ok) { setNote(r.data?.error || 'Couldn’t read that file. Try again.'); return; }
    const d = r.data;
    await load();
    setNote(d.addedPeople.length + d.addedDates.length
      ? `From your contacts: ${[d.addedPeople.length && `${d.addedPeople.length} new ${d.addedPeople.length === 1 ? 'person' : 'people'}`, d.addedDates.length && `${d.addedDates.length} birthday${d.addedDates.length === 1 ? '' : 's'} for people you had`].filter(Boolean).join(' and ')} added.`
      : 'Everyone’s birthday from that file is in Folks already.');
  }, [load]);
  useEffect(() => {
    if (signedIn && Date.now() - Number(store.get(SYNC_KEY) || 0) > SYNC_EVERY) syncBirthdays(false);
  }, [signedIn, syncBirthdays]);

  const people = useMemo(() => state.people || [], [state.people]);
  const dates = useMemo(() => state.dates || [], [state.dates]);
  const notes = useMemo(() => state.notes || [], [state.notes]);
  const gifts = useMemo(() => state.gifts || [], [state.gifts]);

  /** Send a change, then reload. Resolves true (or the new id) when it saved; says so (or why not) in the strip. */
  const send = useCallback(async (method, body, done) => {
    const r = await callApi('/api/folks', { method, body });
    if (!live.current) return false;
    if (r.ok) { if (done) setNote(done); await load(); return r.data?.id || true; }
    setNote(r.data?.error || 'Couldn’t save that. Try again.');
    return false;
  }, [load]);

  const up = useMemo(() => upcoming(people, dates, today, 45), [people, dates, today]);
  const reach = useMemo(() => reachOuts(people, today), [people, today]);
  const shown = useMemo(() => filterPeople(people, { query, archived }), [people, query, archived]);
  const sky = useMemo(() => skyLayout(people, dates, today), [people, dates, today]);
  const nextOf = useMemo(() => {
    const m = new Map();
    for (const d of upcoming(people, dates, today, 366)) if (!m.has(d.person_id)) m.set(d.person_id, d);
    return m;
  }, [people, dates, today]);
  const ideaCount = useMemo(() => {
    const m = new Map();
    for (const g of gifts) if (g.status === 'idea') m.set(g.person_id, (m.get(g.person_id) || 0) + 1);
    return m;
  }, [gifts]);

  const focus = people.find((p) => p.id === focusId && !p.archived) || people.find((p) => p.id === skyFocus(sky.stars)) || null;
  const person = open ? people.find((p) => p.id === open.id) : null;
  const talked = (p) => send('PATCH', { what: 'person', id: p.id, last_talked: today }, `Nice. Marked ${p.name} as talked to today.`);
  const openPerson = (id, tab = 'dates', edit = null) => { setFocusId(id); setOpen({ id, tab, edit }); };
  const showList = (on, find = false) => { list.set(on); if (find) setTimeout(() => search.current?.focus(), 50); };
  // A saved/deleted message clears itself after a while; errors stay until dismissed.
  useEffect(() => {
    if (!note || /couldn|can’t|try again/i.test(note)) return undefined;
    const t = setTimeout(() => setNote(null), 6000);
    return () => clearTimeout(t);
  }, [note]);

  const strip = note && <div className="fk-note" role="status"><span>{note}</span><button type="button" onClick={() => setNote(null)} aria-label="Dismiss"><X weight="bold" aria-hidden="true" /></button></div>;
  const tools = (
    <div className="fk-tools">
      <button type="button" className="hs-btn quiet" disabled={syncing} onClick={() => syncBirthdays(true)}>
        <ArrowsClockwise weight="bold" className={syncing ? 'is-spin' : ''} aria-hidden="true" />{syncing ? 'Reading your calendar…' : 'Sync birthdays from calendar'}
      </button>
      <label className="hs-btn quiet fk-import">
        <UploadSimple weight="bold" aria-hidden="true" />Import contacts file (.vcf)
        <input type="file" accept=".vcf,text/vcard,text/x-vcard" hidden onChange={(e) => { importFile(e.target.files?.[0]); e.target.value = ''; }} />
      </label>
    </div>
  );

  let body;
  if (!signedIn) body = <div className="fk-empty"><h2>Sign in to Hive to see your people</h2><p>Folks is private to you, so Hive needs to know it’s you.</p></div>;
  else if (state.error && !people.length) body = <div className="fk-empty"><h2>Folks couldn’t load</h2><p>{state.error}</p><button type="button" className="hs-btn" onClick={load}>Try again</button></div>;
  else if (state.loading && !people.length) body = <p className="fk-quiet fk-loading">Loading your people…</p>;
  else if (!people.length) {
    body = (
      <div className="fk-empty">
        <h2>Who do you want to remember?</h2>
        <p>Add someone and their birthday. Folks will tell you a week ahead and again the day before, and keep the gift ideas you jot down all year. Only you can see any of it.</p>
        <button type="button" className="hs-btn" onClick={() => setAdding(true)}><Plus weight="bold" aria-hidden="true" />Add the first person</button>
        {tools}
      </div>
    );
  } else if (list.on) {
    body = (
      <div className="fk-listview">
        {strip}
        <section aria-labelledby="fk-up">
          <h2 id="fk-up" className="hs-module-title">Coming up</h2>
          {up.length === 0 ? <p className="fk-quiet">Nothing in the next 45 days. Add a birthday to someone and it shows up here.</p> : (
            <div className="hs-card">
              {up.map((d) => (
                <Row key={d.id} lead={<Avatar name={d.person.name} />} title={d.person.name} onClick={() => openPerson(d.person.id)}
                  detail={`${dateName(d)}${d.note ? `, ${d.note}` : ''} · ${dayLabel(d)}`}
                  trail={d.days === 0 ? 'Today' : d.days === 1 ? 'Tomorrow' : `${d.days} days`} />
              ))}
            </div>
          )}
        </section>
        {reach.length > 0 && (
          <section aria-labelledby="fk-reach">
            <h2 id="fk-reach" className="hs-module-title">Reach out</h2>
            <div className="hs-card">
              {reach.slice(0, 8).map((r) => (
                <div key={r.person.id} className="fk-split">
                  <Row lead={<Avatar name={r.person.name} />} title={r.person.name} onClick={() => openPerson(r.person.id, 'touch')}
                    detail={r.person.last_talked ? `Last talked ${gapLabel(r.since)} ago` : `Added ${gapLabel(r.since)} ago, no catch-up yet`} />
                  <button type="button" className="hs-btn quiet" onClick={() => talked(r.person)}><PhoneCall weight="bold" aria-hidden="true" />Talked today</button>
                </div>
              ))}
            </div>
          </section>
        )}
        <section aria-labelledby="fk-people">
          <h2 id="fk-people" className="hs-module-title">People</h2>
          <div className="fk-bar">
            <label className="fk-search"><MagnifyingGlass weight="bold" aria-hidden="true" />
              <input ref={search} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search people" aria-label="Search people" />
            </label>
            <button type="button" className="fk-chip" aria-pressed={archived} onClick={() => setArchived((v) => !v)}><Archive weight="bold" aria-hidden="true" />Archived</button>
          </div>
          {!shown.length ? <p className="fk-quiet">{query ? 'No one matches. Try fewer letters.' : archived ? 'No one is archived.' : 'No one yet.'}</p> : (
            <div className="hs-card">
              {shown.map((p) => {
                const n = nextOf.get(p.id);
                const ideas = ideaCount.get(p.id) || 0;
                return (
                  <Row key={p.id} lead={<Avatar name={p.name} />} title={p.name} onClick={() => openPerson(p.id)}
                    detail={[p.relationship, n ? `${dateName(n)} ${whenLabel(n.days)}` : ''].filter(Boolean).join(' · ') || 'No dates yet'}
                    trail={ideas > 0 ? <span className="fk-ideas" aria-label={`${ideas} gift ideas`}><Gift weight="bold" aria-hidden="true" />{ideas}</span> : null} />
                );
              })}
            </div>
          )}
        </section>
        {tools}
      </div>
    );
  } else {
    body = (
      <div className="fk-skyview">
        {strip}
        <Sky stars={sky.stars} focusId={focus?.id} onPick={setFocusId} onOpen={(id) => openPerson(id)} />
        <div className="fk-side">
          <p className="fk-legend">Closer means you talked recently. A ring means a date is near.{sky.hidden > 0 && <> <button type="button" className="fk-link" onClick={() => showList(true)}>{sky.hidden} more in the list</button></>}</p>
          {focus && (
            <div className="fk-focus">
              <button type="button" className="fk-focus-card" onClick={() => openPerson(focus.id)} aria-label={`Open ${focus.name}`}>
                <Avatar name={focus.name} big />
                <span className="fk-focus-text">
                  <strong>{focus.name}</strong>
                  <small>{nextLine(nextOf.get(focus.id)) || focus.relationship || 'No dates yet'}</small>
                  <small>{focus.last_talked ? `Talked ${gapLabel(daysBetween(focus.last_talked, today))} ago` : 'No catch-up logged yet'}</small>
                </span>
                <CaretRight weight="bold" aria-hidden="true" />
              </button>
              <div className="fk-quick">
                <button type="button" className="hs-btn quiet" onClick={() => talked(focus)}><PhoneCall weight="bold" aria-hidden="true" />Talked today</button>
                <button type="button" className="hs-btn quiet" onClick={() => openPerson(focus.id, 'gifts', { type: 'gift' })}><Gift weight="bold" aria-hidden="true" />Gift idea</button>
                <button type="button" className="hs-btn quiet" onClick={() => openPerson(focus.id, 'notes')}><Note weight="bold" aria-hidden="true" />Note</button>
              </div>
            </div>
          )}
          {up.length > 0 && (
            <section aria-labelledby="fk-soon" className="fk-soon">
              <h2 id="fk-soon" className="hs-module-title">Coming up</h2>
              <ul>
                {up.slice(0, 6).map((d) => (
                  <li key={d.id}>
                    <button type="button" className={`fk-soon-chip${d.days <= 1 ? ' is-near' : ''}`} onClick={() => { setFocusId(d.person.id); openPerson(d.person.id); }}>
                      <b>{d.days === 0 ? 'Today' : d.days === 1 ? 'Tomorrow' : dayLabel(d)}</b>
                      <span>{d.person.name}</span>
                      <small>{dateName(d)}{d.note ? `, ${d.note}` : ''}</small>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {reach.length > 0 && (
            <button type="button" className="fk-link fk-reachlink" onClick={() => showList(true)}>
              {reach.length === 1 ? `${reach[0].person.name} is due a catch-up` : `${reach.length} people are due a catch-up`}
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="fk">
      <AppShell app="folks" onHome={onHome}
        list={signedIn && people.length ? { on: list.on, set: showList, objectLabel: 'Sky' } : undefined}
        actions={signedIn && people.length ? <ShellButton icon={MagnifyingGlass} label="Search people" onClick={() => showList(true, true)} /> : undefined}
        ask={{ placeholder: 'Ask about your people' }}
        fab={signedIn ? { icon: Plus, label: 'Add a person', onClick: () => setAdding(true) } : undefined}>
        {body}
      </AppShell>
      {person && (
        <PersonSheet key={person.id} person={person} today={today} next={nextOf.get(person.id)} open={open} setOpen={setOpen}
          dates={dates.filter((d) => d.person_id === person.id)} notes={notes.filter((n) => n.person_id === person.id)} gifts={gifts.filter((g) => g.person_id === person.id)}
          send={send} talked={() => talked(person)} note={note} clearNote={() => setNote(null)} onClose={() => setOpen(null)} />
      )}
      {adding && (
        <DetailSheet app="folks" title="Add a person" onClose={() => setAdding(false)}>
          <PersonForm sheet={{}} onClose={() => setAdding(false)} send={send} onMade={(id) => { setAdding(false); if (id && id !== true) openPerson(id); }} />
        </DetailSheet>
      )}
    </div>
  );
}

/**
 * The sky: you at the center, each person a star. Closer means you talked
 * more recently; a ring means a date is near. Tap a star to bring it into
 * focus, tap it again (or the card below) to open the person.
 */
function Sky({ stars, focusId, onPick, onOpen }) {
  return (
    <div className="fk-sky">
      <svg className="fk-sky-lines" viewBox="-100 -100 200 200" aria-hidden="true" preserveAspectRatio="xMidYMid meet">
        {SKY_ORBITS.map((r) => <circle key={r} r={r * 100} className="fk-orbit" />)}
        {stars.map((s) => <line key={s.person.id} x1="0" y1="0" x2={s.x * 100} y2={s.y * 100} className={s.person.id === focusId ? 'is-on' : ''} />)}
      </svg>
      <span className="fk-you" aria-hidden="true">You</span>
      <ul className="fk-stars" aria-label="Your people. Closer to the center means you talked more recently.">
        {stars.map((s, i) => {
          const on = s.person.id === focusId;
          const label = `${s.person.name}, ${s.since === null ? 'no catch-up logged yet' : `talked ${gapLabel(s.since)} ago`}${s.next && s.soon ? `, ${nextLine(s.next)}` : ''}`;
          return (
            <li key={s.person.id} style={{ '--x': s.x, '--y': s.y, '--i': i, '--av': tintOf(s.person.name) }}>
              <button type="button" className={`fk-star${on ? ' is-on' : ''}${s.soon ? ' is-soon' : ''}${s.overdue ? ' is-due' : ''}`}
                aria-label={label} aria-pressed={on} onClick={() => (on ? onOpen(s.person.id) : onPick(s.person.id))}>
                {initials(s.person.name)}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const TABS = [{ key: 'dates', label: 'Dates' }, { key: 'gifts', label: 'Gifts' }, { key: 'notes', label: 'Notes' }, { key: 'touch', label: 'Touch' }];

/** One person, in the rising sheet: dates, gifts, notes and staying in touch. Editing happens inside the sheet. */
function PersonSheet({ person, today, next, open, setOpen, dates, notes, gifts, send, talked, note, clearNote, onClose }) {
  const tab = open.tab || 'dates';
  const edit = open.edit;
  const setTab = (t) => setOpen((o) => ({ ...o, tab: t, edit: null }));
  const setEdit = (e) => setOpen((o) => ({ ...o, edit: e }));
  const done = () => setEdit(null);
  const [kind, setKind] = useState('told');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);

  const addNote = async (e) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    const ok = await send('POST', { what: 'note', person_id: person.id, kind, body: text });
    if (!live.current) return;
    setBusy(false);
    if (ok) setText('');
  };
  const reachLabel = REACH.find(([d]) => d === (person.reach_every_days || 0))?.[1] || `Every ${person.reach_every_days} days`;
  const ideas = gifts.filter((g) => g.status !== 'given');
  const given = gifts.filter((g) => g.status === 'given');
  const status = [nextLine(next) || person.relationship || 'No dates yet', person.archived ? 'archived' : ''].filter(Boolean).join(' · ');

  let content;
  if (edit?.type === 'person') content = <Editing title="Edit person"><PersonForm sheet={{ person }} onClose={done} send={send} onGone={onClose} /></Editing>;
  else if (edit?.type === 'date') content = <Editing title={edit.date ? 'Edit date' : 'Add a date'}><DateForm sheet={{ personId: person.id, date: edit.date }} onClose={done} send={send} /></Editing>;
  else if (edit?.type === 'gift') content = <Editing title={edit.gift ? 'Edit gift' : 'Add a gift idea'}><GiftForm sheet={{ personId: person.id, gift: edit.gift }} onClose={done} send={send} /></Editing>;
  else if (tab === 'dates') {
    content = (
      <Module>
        {!dates.length && <p className="fk-quiet fk-pad">No dates yet. Add a birthday and you’ll get a heads-up a week ahead.</p>}
        {dates.map((d) => {
          const Icon = KIND_ICON[d.kind] || CalendarBlank;
          const n = nextOccurrence(d, today);
          return (
            <Row key={d.id} lead={<Icon weight="bold" aria-hidden="true" />} title={dateName(d)} detail={`${dayLabel(d)}${d.year ? `, ${d.year}` : ''}`}
              trail={n ? whenLabel(n.days) : null} onClick={() => setEdit({ type: 'date', date: d })} />
          );
        })}
        <button type="button" className="fk-addrow" onClick={() => setEdit({ type: 'date' })}><Plus weight="bold" aria-hidden="true" />Add a date</button>
      </Module>
    );
  } else if (tab === 'gifts') {
    content = (
      <>
        {!gifts.length && <p className="fk-quiet">Jot ideas whenever you think of one. They stay secret: reminders only say how many you saved.</p>}
        {ideas.length > 0 && (
          <Module title="Ideas and bought">
            {ideas.map((g) => (
              <div key={g.id} className="fk-split">
                <GiftRow g={g} onOpen={() => setEdit({ type: 'gift', gift: g })} />
                {g.status === 'idea' && <button type="button" className="hs-btn quiet" onClick={() => send('PATCH', { what: 'gift', id: g.id, status: 'bought' }, `Marked ${g.title} as bought.`)}><Check weight="bold" aria-hidden="true" />Mark bought</button>}
              </div>
            ))}
          </Module>
        )}
        {given.length > 0 && <Module title="Given">{given.map((g) => <GiftRow key={g.id} g={g} onOpen={() => setEdit({ type: 'gift', gift: g })} />)}</Module>}
        <button type="button" className="hs-btn fk-wide" onClick={() => setEdit({ type: 'gift' })}><Plus weight="bold" aria-hidden="true" />Add a gift idea</button>
      </>
    );
  } else if (tab === 'notes') {
    content = (
      <>
        <form className="fk-compose" onSubmit={addNote}>
          <label className="hs-sr" htmlFor="fk-note-text">What should you remember?</label>
          <textarea id="fk-note-text" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="New job, dog is sick, loves dark chocolate…" maxLength={2000} />
          <div className="fk-compose-row">
            <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind of note">{NOTE_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            <button type="submit" className="hs-btn" disabled={busy || !text.trim()} title={!text.trim() ? 'Type a note first' : undefined}>{busy ? 'Saving…' : 'Save note'}</button>
          </div>
        </form>
        {!notes.length && <p className="fk-quiet">Nothing yet. Jot what they tell you and you can ask about it next time.</p>}
        <ul className="fk-notes">
          {notes.map((n) => (
            <li key={n.id}>
              <span className="fk-kind">{NOTE_KINDS.find(([v]) => v === n.kind)?.[1] || n.kind}</span>
              <p>{n.body}</p>
              <small>{String(n.created_at).slice(0, 10)}</small>
              <button type="button" className="fk-x" aria-label="Delete this note" onClick={() => send('DELETE', { what: 'note', id: n.id }, 'Note deleted.')}><Trash weight="bold" aria-hidden="true" /></button>
            </li>
          ))}
        </ul>
      </>
    );
  } else {
    content = (
      <Module>
        <Row title="Last talked" trail={person.last_talked ? `${gapLabel(Math.max(0, daysBetween(person.last_talked, today)))} ago` : 'Not yet'} />
        <Row title="Remind me to reach out" trail={reachLabel} onClick={() => setEdit({ type: 'person' })} />
        <div className="fk-pad"><button type="button" className="hs-btn" onClick={talked}><PhoneCall weight="bold" aria-hidden="true" />Talked today</button></div>
      </Module>
    );
  }

  return (
    <DetailSheet app="folks" title={person.name} status={status} tabs={TABS} tab={tab} onTab={setTab} onClose={onClose} label={person.name}
      actions={edit ? null : <>
        <button type="button" className="hs-btn" onClick={talked}><PhoneCall weight="bold" aria-hidden="true" />Talked today</button>
        <button type="button" className="hs-btn quiet" onClick={() => setEdit({ type: 'person' })}><PencilSimple weight="bold" aria-hidden="true" />Edit</button>
      </>}>
      <div className="fk-sheetbody">
        {note && <div className="fk-note" role="status"><span>{note}</span><button type="button" onClick={clearNote} aria-label="Dismiss"><X weight="bold" aria-hidden="true" /></button></div>}
        {content}
      </div>
    </DetailSheet>
  );
}

function Editing({ title, children }) {
  return <section className="fk-editing" aria-label={title}><h3 className="hs-module-title">{title}</h3><div className="hs-card fk-pad">{children}</div></section>;
}

function GiftRow({ g, onOpen }) {
  return (
    <Row lead={<Gift weight="bold" aria-hidden="true" />} title={g.title} onClick={onOpen}
      detail={[STATUS.find(([v]) => v === g.status)?.[1], g.year, money(g.price), g.reaction].filter(Boolean).join(' · ')}
      trail={g.status === 'bought' ? <Check weight="bold" aria-label="Bought" /> : null} />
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

function PersonForm({ sheet, onClose, send, onGone, onMade }) {
  const p = sheet.person;
  const f = useForm({ name: p?.name || '', relationship: p?.relationship || '', reach: String(p?.reach_every_days || 0), month: '', day: '', year: '' });
  const { form, set, busy, err, setBusy, setErr, sure, setSure, live } = f;
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    const body = { what: 'person', name: form.name, relationship: form.relationship, reach_every_days: Number(form.reach) || null };
    if (p) {
      const ok = await send('PATCH', { ...body, id: p.id }, 'Saved.');
      if (!live.current) return;
      setBusy(false);
      if (ok) onClose(); else setErr('Couldn’t save that. Check the name and try again.');
      return;
    }
    const id = await send('POST', body);
    if (!live.current) return;
    if (!id) { setBusy(false); setErr('Couldn’t save that. Add a name and try again.'); return; }
    // A birthday typed on the same form goes straight on.
    if (form.month && form.day && id !== true) {
      await send('POST', { what: 'date', person_id: id, kind: 'birthday', month: form.month, day: form.day, year: form.year || null }, 'Added. You’ll get a heads-up a week before.');
    }
    if (!live.current) return;
    setBusy(false);
    onMade(id);
  };
  const del = async () => { setBusy(true); const ok = await send('DELETE', { what: 'person', id: p.id }, `${p.name} deleted.`); if (live.current) { setBusy(false); if (ok) onGone(); } };
  return (
    <form className="fk-form" onSubmit={submit}>
      <label>Name<input value={form.name} onChange={set('name')} maxLength={120} autoFocus={!p} autoComplete="off" /></label>
      <label>Who are they to you?<input value={form.relationship} onChange={set('relationship')} maxLength={60} placeholder="Friend, grandma, neighbor…" autoComplete="off" /></label>
      {!p && (
        <fieldset className="fk-birthday">
          <legend>Birthday (optional)</legend>
          <MonthDay form={form} set={set} />
        </fieldset>
      )}
      <label>Remind me to reach out
        <select value={form.reach} onChange={set('reach')}>{REACH.map(([d, l]) => <option key={d} value={d}>{l}</option>)}</select>
      </label>
      {err && <p className="fk-err" role="alert">{err}</p>}
      <footer>
        {p && (sure
          ? <><button type="button" className="hs-btn quiet" onClick={() => setSure(false)}>Keep</button><button type="button" className="hs-btn fk-danger" disabled={busy} onClick={del}>Delete everything about them</button></>
          : <><button type="button" className="hs-btn quiet" onClick={() => setSure(true)}><Trash weight="bold" aria-hidden="true" />Delete</button>
            <button type="button" className="hs-btn quiet" disabled={busy} onClick={async () => { const ok = await send('PATCH', { what: 'person', id: p.id, archived: !p.archived }, p.archived ? 'Restored.' : 'Archived.'); if (ok && live.current) onClose(); }}><Archive weight="bold" aria-hidden="true" />{p.archived ? 'Restore' : 'Archive'}</button></>)}
        {!sure && <button type="button" className="hs-btn quiet" onClick={onClose}>Cancel</button>}
        <button type="submit" className="hs-btn" disabled={busy || !form.name.trim()}>{busy ? 'Saving…' : 'Save'}</button>
      </footer>
    </form>
  );
}

function MonthDay({ form, set }) {
  return (
    <div className="fk-md">
      <label>Month<select value={form.month} onChange={set('month')}><option value="">Month</option>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></label>
      <label>Day<input type="number" inputMode="numeric" min="1" max="31" value={form.day} onChange={set('day')} placeholder="Day" /></label>
      <label>Year<input type="number" inputMode="numeric" min="1900" max="2200" value={form.year} onChange={set('year')} placeholder="Optional" /></label>
    </div>
  );
}

function DateForm({ sheet, onClose, send }) {
  const d = sheet.date;
  const f = useForm({ kind: d?.kind || 'birthday', label: d?.label || '', month: d ? String(d.month) : '', day: d ? String(d.day) : '', year: d?.year ? String(d.year) : '' });
  const { form, set, setForm, busy, setBusy, err, setErr, sure, setSure, live } = f;
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    const body = { what: 'date', kind: form.kind, label: form.kind === 'other' ? form.label : '', month: form.month, day: form.day, year: form.year || null };
    const ok = d ? await send('PATCH', { ...body, id: d.id }, 'Saved.') : await send('POST', { ...body, person_id: sheet.personId }, 'Added. You’ll get a heads-up a week before.');
    if (!live.current) return;
    setBusy(false);
    if (ok) onClose(); else setErr('Couldn’t save that. Check the month and day.');
  };
  const del = async () => { setBusy(true); const ok = await send('DELETE', { what: 'date', id: d.id }, 'Date deleted.'); if (live.current) { setBusy(false); if (ok) onClose(); } };
  return (
    <form className="fk-form" onSubmit={submit}>
      <div className="fk-seg" role="radiogroup" aria-label="Kind of date">
        {[['birthday', 'Birthday'], ['anniversary', 'Anniversary'], ['other', 'Other']].map(([v, l]) => (
          <button key={v} type="button" role="radio" aria-checked={form.kind === v} className={form.kind === v ? 'is-on' : ''} onClick={() => setForm((x) => ({ ...x, kind: v }))}>{l}</button>
        ))}
      </div>
      {form.kind === 'other' && <label>What is it?<input value={form.label} onChange={set('label')} maxLength={60} placeholder="Graduation, gotcha day…" autoComplete="off" /></label>}
      <MonthDay form={form} set={set} />
      {err && <p className="fk-err" role="alert">{err}</p>}
      <footer>
        {d && (sure
          ? <><button type="button" className="hs-btn quiet" onClick={() => setSure(false)}>Keep</button><button type="button" className="hs-btn fk-danger" disabled={busy} onClick={del}>Delete it</button></>
          : <button type="button" className="hs-btn quiet" onClick={() => setSure(true)}><Trash weight="bold" aria-hidden="true" />Delete</button>)}
        {!sure && <button type="button" className="hs-btn quiet" onClick={onClose}>Cancel</button>}
        <button type="submit" className="hs-btn" disabled={busy || !form.month || !form.day}>{busy ? 'Saving…' : 'Save'}</button>
      </footer>
    </form>
  );
}

function GiftForm({ sheet, onClose, send }) {
  const g = sheet.gift;
  const f = useForm({ title: g?.title || '', link: g?.link || '', price: g?.price ?? '', status: g?.status || 'idea', year: g?.year ? String(g.year) : '', reaction: g?.reaction || '' });
  const { form, set, setForm, busy, setBusy, err, setErr, sure, setSure, live } = f;
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    const body = { what: 'gift', title: form.title, link: form.link, price: form.price === '' ? null : form.price, status: form.status, year: form.status === 'given' ? form.year || null : null, reaction: form.reaction };
    const ok = g ? await send('PATCH', { ...body, id: g.id }, 'Saved.') : await send('POST', { ...body, person_id: sheet.personId }, 'Saved. It stays secret.');
    if (!live.current) return;
    setBusy(false);
    if (ok) onClose(); else setErr('Couldn’t save that. Check the title and price.');
  };
  const del = async () => { setBusy(true); const ok = await send('DELETE', { what: 'gift', id: g.id }, 'Gift deleted.'); if (live.current) { setBusy(false); if (ok) onClose(); } };
  return (
    <form className="fk-form" onSubmit={submit}>
      <label>What is it?<input value={form.title} onChange={set('title')} maxLength={200} autoFocus={!g} autoComplete="off" placeholder="Wool socks, the blue kettle…" /></label>
      <div className="fk-seg" role="radiogroup" aria-label="Where it stands">
        {STATUS.map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={form.status === v} className={form.status === v ? 'is-on' : ''} onClick={() => setForm((x) => ({ ...x, status: v, year: v === 'given' && !x.year ? String(new Date().getFullYear()) : x.year }))}>{l}</button>)}
      </div>
      <label>Link<input type="url" inputMode="url" value={form.link} onChange={set('link')} maxLength={500} placeholder="Where to buy it (optional)" /></label>
      <label>Price<input type="number" inputMode="decimal" min="0" step="0.01" value={form.price} onChange={set('price')} placeholder="Optional" /></label>
      {form.status === 'given' && (
        <>
          <label>Year given<input type="number" inputMode="numeric" min="1900" max="2200" value={form.year} onChange={set('year')} /></label>
          <label>How did it land?<input value={form.reaction} onChange={set('reaction')} maxLength={500} placeholder="Loved it, wore it all winter…" /></label>
        </>
      )}
      {err && <p className="fk-err" role="alert">{err}</p>}
      <footer>
        {g && (sure
          ? <><button type="button" className="hs-btn quiet" onClick={() => setSure(false)}>Keep</button><button type="button" className="hs-btn fk-danger" disabled={busy} onClick={del}>Delete it</button></>
          : <button type="button" className="hs-btn quiet" onClick={() => setSure(true)}><Trash weight="bold" aria-hidden="true" />Delete</button>)}
        {!sure && <button type="button" className="hs-btn quiet" onClick={onClose}>Cancel</button>}
        <button type="submit" className="hs-btn" disabled={busy || !form.title.trim()}>{busy ? 'Saving…' : 'Save'}</button>
      </footer>
    </form>
  );
}
