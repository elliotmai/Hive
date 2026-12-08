import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AddressBook, Archive, ArrowsClockwise, UploadSimple, CalendarBlank, Cake, CaretLeft, Check, Gift, Heart, MagnifyingGlass, Note, PencilSimple, PhoneCall, Plus, Trash, X,
} from '@phosphor-icons/react';
import '@/styles/folks.css';
import { callApi } from '@/data/api';
import {
  dateName, dayLabel, filterPeople, gapLabel, initials, nextOccurrence, reachOuts, todayIn, upcoming, whenLabel,
} from './folksModel';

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
  const [tab, setTab] = useState('week');
  const [query, setQuery] = useState('');
  const [archived, setArchived] = useState(false);
  const [openId, setOpenId] = useState(null);
  const [sheet, setSheet] = useState(null);
  const [note, setNote] = useState(null);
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

  /** Send a change, then reload. Resolves true when it saved; says so (or why not) in the strip at the top. */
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

  const person = openId ? people.find((p) => p.id === openId) : null;
  const talked = (p) => send('PATCH', { what: 'person', id: p.id, last_talked: today }, `Nice. Marked ${p.name} as talked to today.`);

  if (person) {
    return (
      <div className="fk">
        <PersonPage
          person={person} today={today} dates={dates.filter((d) => d.person_id === person.id)}
          notes={notes.filter((n) => n.person_id === person.id)} gifts={gifts.filter((g) => g.person_id === person.id)}
          onBack={() => setOpenId(null)} setSheet={setSheet} send={send} talked={() => talked(person)} note={note} clearNote={() => setNote(null)}
        />
        {sheet && <Sheets sheet={sheet} onClose={() => setSheet(null)} send={send} onGone={() => { setSheet(null); setOpenId(null); }} />}
      </div>
    );
  }

  return (
    <div className="fk">
      <header className="fk-top">
        <button type="button" className="fk-home" onClick={onHome}><CaretLeft weight="bold" aria-hidden="true" />Hive</button>
        <h1><AddressBook weight="bold" aria-hidden="true" />Folks</h1>
        {signedIn && <button type="button" className="fk-add" onClick={() => setSheet({ type: 'person' })}><Plus weight="bold" aria-hidden="true" />Add person</button>}
      </header>
      <main className="fk-main">
        <div className="fk-page">
          {!signedIn && <div className="fk-empty"><h2>Sign in to Hive to see your people</h2><p>Folks is private to you, so Hive needs to know it’s you.</p></div>}
          {signedIn && (
            <>
              <div className="fk-tabs" role="tablist" aria-label="Folks">
                {[['week', 'This week'], ['people', 'People']].map(([id, label]) => (
                  <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'is-on' : ''} onClick={() => setTab(id)}>{label}</button>
                ))}
              </div>
              <button type="button" className="fk-chip fk-sync" disabled={syncing} onClick={() => syncBirthdays(true)}>
                <ArrowsClockwise weight="bold" className={syncing ? 'is-spin' : ''} aria-hidden="true" />{syncing ? 'Reading your calendar…' : 'Sync birthdays from calendar'}
              </button>
              <label className="fk-chip fk-sync fk-import">
                <UploadSimple weight="bold" aria-hidden="true" />Import birthdays from contacts file (.vcf)
                <input type="file" accept=".vcf,text/vcard,text/x-vcard" hidden onChange={(e) => { importFile(e.target.files?.[0]); e.target.value = ''; }} />
              </label>
              {note && <div className="fk-note" role="status"><span>{note}</span><button type="button" onClick={() => setNote(null)} aria-label="Dismiss"><X weight="bold" aria-hidden="true" /></button></div>}
              {state.error && !people.length && <div className="fk-empty"><h2>Folks couldn’t load</h2><p>{state.error}</p></div>}
              {state.loading && !people.length && !state.error && <p className="fk-quiet">Loading…</p>}

              {!state.loading && !state.error && !people.length && (
                <div className="fk-empty">
                  <h2>Who do you want to remember?</h2>
                  <p>Add someone and their birthday. Folks will tell you a week ahead and again the day before, and keep the gift ideas you jot down all year. Only you can see any of it.</p>
                  <button type="button" className="fk-btn is-primary" onClick={() => setSheet({ type: 'person' })}><Plus weight="bold" aria-hidden="true" />Add the first person</button>
                </div>
              )}

              {tab === 'week' && people.length > 0 && (
                <>
                  <section aria-labelledby="fk-up">
                    <h2 id="fk-up" className="fk-h">Coming up</h2>
                    {up.length === 0 && <p className="fk-quiet">Nothing in the next 45 days. Add a birthday to someone and it shows up here.</p>}
                    <ul className="fk-list">
                      {up.map((d) => (
                        <li key={d.id}>
                          <button type="button" className={`fk-row${d.days <= 1 ? ' is-soon' : ''}`} onClick={() => setOpenId(d.person.id)} aria-label={`${d.person.name}, ${dateName(d)} ${whenLabel(d.days)}`}>
                            <Avatar name={d.person.name} />
                            <span className="fk-who">
                              <strong>{d.person.name}</strong>
                              <small>{dateName(d)}{d.note ? `, ${d.note}` : ''} · {dayLabel(d)}</small>
                            </span>
                            <span className="fk-when">{d.days === 0 ? <b>Today</b> : d.days === 1 ? <b>Tomorrow</b> : <><b className="fk-num">{d.days}</b><small>days</small></>}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                  {reach.length > 0 && (
                    <section aria-labelledby="fk-reach">
                      <h2 id="fk-reach" className="fk-h">Reach out</h2>
                      <ul className="fk-list">
                        {reach.slice(0, 8).map((r) => (
                          <li key={r.person.id} className="fk-row is-split">
                            <button type="button" className="fk-row-main" onClick={() => setOpenId(r.person.id)}>
                              <Avatar name={r.person.name} />
                              <span className="fk-who"><strong>{r.person.name}</strong><small>{r.person.last_talked ? `Last talked ${gapLabel(r.since)} ago` : `Added ${gapLabel(r.since)} ago, no catch-up yet`}</small></span>
                            </button>
                            <button type="button" className="fk-btn" onClick={() => talked(r.person)}><PhoneCall weight="bold" aria-hidden="true" />Talked today</button>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}
                </>
              )}

              {tab === 'people' && people.length > 0 && (
                <>
                  <div className="fk-bar">
                    <label className="fk-search"><MagnifyingGlass weight="bold" aria-hidden="true" />
                      <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search people" aria-label="Search people" />
                    </label>
                    <button type="button" className="fk-chip" aria-pressed={archived} onClick={() => setArchived((v) => !v)}><Archive weight="bold" aria-hidden="true" />Archived</button>
                  </div>
                  {!shown.length && <p className="fk-quiet">{query ? 'No one matches. Try fewer letters.' : archived ? 'No one is archived.' : 'No one yet.'}</p>}
                  <ul className="fk-list">
                    {shown.map((p) => {
                      const n = nextOf.get(p.id);
                      const ideas = ideaCount.get(p.id) || 0;
                      return (
                        <li key={p.id}>
                          <button type="button" className="fk-row" onClick={() => setOpenId(p.id)}>
                            <Avatar name={p.name} />
                            <span className="fk-who">
                              <strong>{p.name}</strong>
                              <small>{[p.relationship, n ? `${dateName(n)} ${whenLabel(n.days)}` : ''].filter(Boolean).join(' · ') || 'No dates yet'}</small>
                            </span>
                            {ideas > 0 && <span className="fk-ideas" aria-label={`${ideas} gift ideas`}><Gift weight="bold" aria-hidden="true" />{ideas}</span>}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </>
          )}
        </div>
      </main>
      {sheet && <Sheets sheet={sheet} onClose={() => setSheet(null)} send={send} onGone={() => setSheet(null)} onMade={(id) => { setSheet(null); if (id && id !== true) setOpenId(id); }} />}
    </div>
  );
}

/** One person: their dates, reach-out rhythm, what they told you and the gifts. */
function PersonPage({ person, today, dates, notes, gifts, onBack, setSheet, send, talked, note, clearNote }) {
  const [tab, setTab] = useState('notes');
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

  return (
    <>
      <header className="fk-top">
        <button type="button" className="fk-home" onClick={onBack}><CaretLeft weight="bold" aria-hidden="true" />Folks</button>
        <span className="fk-spacer" />
        <button type="button" className="fk-chip" onClick={() => setSheet({ type: 'person', person })}><PencilSimple weight="bold" aria-hidden="true" />Edit</button>
      </header>
      <main className="fk-main">
        <div className="fk-page">
          <div className="fk-hero">
            <Avatar name={person.name} big />
            <div><h2>{person.name}</h2><p>{person.relationship || 'No relationship set'}{person.archived ? ' · archived' : ''}</p></div>
          </div>
          {note && <div className="fk-note" role="status"><span>{note}</span><button type="button" onClick={clearNote} aria-label="Dismiss"><X weight="bold" aria-hidden="true" /></button></div>}

          <section className="fk-card" aria-labelledby="fk-dates">
            <header><h3 id="fk-dates">Dates</h3><button type="button" className="fk-chip" onClick={() => setSheet({ type: 'date', personId: person.id })}><Plus weight="bold" aria-hidden="true" />Add</button></header>
            {!dates.length && <p className="fk-quiet">No dates yet. Add a birthday and you’ll get a heads-up a week ahead.</p>}
            <ul className="fk-plain">
              {dates.map((d) => {
                const Icon = KIND_ICON[d.kind] || CalendarBlank;
                const next = nextOccurrence(d, today);
                return (
                  <li key={d.id}>
                    <button type="button" className="fk-line" onClick={() => setSheet({ type: 'date', personId: person.id, date: d })} aria-label={`Edit ${dateName(d)}`}>
                      <Icon weight="bold" aria-hidden="true" />
                      <span><strong>{dateName(d)}</strong><small>{dayLabel(d)}{d.year ? `, ${d.year}` : ''}</small></span>
                      {next && <small className="fk-next">{whenLabel(next.days)}</small>}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="fk-card" aria-labelledby="fk-touch">
            <header><h3 id="fk-touch">Staying in touch</h3></header>
            <p className="fk-quiet">
              {person.last_talked ? `Last talked ${gapLabel(Math.max(0, Math.round((Date.parse(today) - Date.parse(person.last_talked)) / 86400000)))} ago.` : 'No catch-up logged yet.'}{' '}
              Reminder: {reachLabel.toLowerCase()}.
            </p>
            <button type="button" className="fk-btn" onClick={talked}><PhoneCall weight="bold" aria-hidden="true" />Talked today</button>
          </section>

          <div className="fk-tabs is-inner" role="tablist" aria-label="Notes and gifts">
            <button type="button" role="tab" aria-selected={tab === 'notes'} className={tab === 'notes' ? 'is-on' : ''} onClick={() => setTab('notes')}><Note weight="bold" aria-hidden="true" />Notes</button>
            <button type="button" role="tab" aria-selected={tab === 'gifts'} className={tab === 'gifts' ? 'is-on' : ''} onClick={() => setTab('gifts')}><Gift weight="bold" aria-hidden="true" />Gifts</button>
          </div>

          {tab === 'notes' && (
            <section aria-label="Notes">
              <form className="fk-compose" onSubmit={addNote}>
                <label className="fk-sr" htmlFor="fk-note-text">What should you remember?</label>
                <textarea id="fk-note-text" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="New job, dog is sick, loves dark chocolate…" maxLength={2000} />
                <div className="fk-compose-row">
                  <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind of note">{NOTE_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
                  <button type="submit" className="fk-btn is-primary" disabled={busy || !text.trim()}>{busy ? 'Saving…' : 'Save note'}</button>
                </div>
              </form>
              {!notes.length && <p className="fk-quiet">Nothing yet. Jot what they tell you and you can ask about it next time.</p>}
              <ul className="fk-plain fk-notes">
                {notes.map((n) => (
                  <li key={n.id}>
                    <span className="fk-kind">{NOTE_KINDS.find(([v]) => v === n.kind)?.[1] || n.kind}</span>
                    <p>{n.body}</p>
                    <small>{String(n.created_at).slice(0, 10)}</small>
                    <button type="button" className="fk-x" aria-label="Delete this note" onClick={() => send('DELETE', { what: 'note', id: n.id }, 'Note deleted.')}><Trash weight="bold" aria-hidden="true" /></button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {tab === 'gifts' && (
            <section aria-label="Gifts">
              <button type="button" className="fk-btn is-primary fk-wide" onClick={() => setSheet({ type: 'gift', personId: person.id })}><Plus weight="bold" aria-hidden="true" />Add a gift idea</button>
              {!gifts.length && <p className="fk-quiet">Jot ideas whenever you think of one. They stay secret: reminders only say how many you saved.</p>}
              {ideas.length > 0 && <h3 className="fk-h">Ideas and bought</h3>}
              <ul className="fk-plain">{ideas.map((g) => <GiftRow key={g.id} g={g} onOpen={() => setSheet({ type: 'gift', personId: person.id, gift: g })} />)}</ul>
              {given.length > 0 && <h3 className="fk-h">Given</h3>}
              <ul className="fk-plain">{given.map((g) => <GiftRow key={g.id} g={g} onOpen={() => setSheet({ type: 'gift', personId: person.id, gift: g })} />)}</ul>
            </section>
          )}
        </div>
      </main>
    </>
  );
}

function GiftRow({ g, onOpen }) {
  return (
    <li>
      <button type="button" className="fk-line is-gift" onClick={onOpen} aria-label={`Open ${g.title}`}>
        <Gift weight="bold" aria-hidden="true" />
        <span>
          <strong>{g.title}</strong>
          <small>{[STATUS.find(([v]) => v === g.status)?.[1], g.year, money(g.price), g.reaction].filter(Boolean).join(' · ')}</small>
        </span>
        {g.status === 'bought' && <Check weight="bold" aria-label="Bought" />}
      </button>
    </li>
  );
}

/** The forms that slide up: a person, a date, a gift. */
function Sheets({ sheet, onClose, send, onGone, onMade }) {
  const Form = { person: PersonForm, date: DateForm, gift: GiftForm }[sheet.type];
  return (
    <div className="fk-scrim" onClick={onClose}>
      <div className="fk-sheet" role="dialog" aria-modal="true" aria-label={sheet.type === 'person' ? (sheet.person ? 'Edit person' : 'Add a person') : sheet.type === 'date' ? 'Date' : 'Gift'} onClick={(e) => e.stopPropagation()}>
        <Form sheet={sheet} onClose={onClose} send={send} onGone={onGone} onMade={onMade} />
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
  return (
    <header>
      <h2>{title}</h2>
      <button type="button" onClick={onClose} aria-label="Close"><X weight="bold" aria-hidden="true" /></button>
    </header>
  );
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
    <form onSubmit={submit}>
      <SheetHead title={p ? 'Edit person' : 'Add a person'} onClose={onClose} />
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
          ? <><button type="button" className="fk-btn" onClick={() => setSure(false)}>Keep</button><button type="button" className="fk-btn is-danger" disabled={busy} onClick={del}>Delete everything about them</button></>
          : <><button type="button" className="fk-btn" onClick={() => setSure(true)}><Trash weight="bold" aria-hidden="true" />Delete</button>
            <button type="button" className="fk-btn" disabled={busy} onClick={async () => { const ok = await send('PATCH', { what: 'person', id: p.id, archived: !p.archived }, p.archived ? 'Restored.' : 'Archived.'); if (ok && live.current) onClose(); }}><Archive weight="bold" aria-hidden="true" />{p.archived ? 'Restore' : 'Archive'}</button></>)}
        <button type="submit" className="fk-btn is-primary" disabled={busy || !form.name.trim()}>{busy ? 'Saving…' : 'Save'}</button>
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
    <form onSubmit={submit}>
      <SheetHead title={d ? 'Edit date' : 'Add a date'} onClose={onClose} />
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
          ? <><button type="button" className="fk-btn" onClick={() => setSure(false)}>Keep</button><button type="button" className="fk-btn is-danger" disabled={busy} onClick={del}>Delete it</button></>
          : <button type="button" className="fk-btn" onClick={() => setSure(true)}><Trash weight="bold" aria-hidden="true" />Delete</button>)}
        <button type="submit" className="fk-btn is-primary" disabled={busy || !form.month || !form.day}>{busy ? 'Saving…' : 'Save'}</button>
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
    <form onSubmit={submit}>
      <SheetHead title={g ? 'Edit gift' : 'Add a gift idea'} onClose={onClose} />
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
          ? <><button type="button" className="fk-btn" onClick={() => setSure(false)}>Keep</button><button type="button" className="fk-btn is-danger" disabled={busy} onClick={del}>Delete it</button></>
          : <button type="button" className="fk-btn" onClick={() => setSure(true)}><Trash weight="bold" aria-hidden="true" />Delete</button>)}
        <button type="submit" className="fk-btn is-primary" disabled={busy || !form.title.trim()}>{busy ? 'Saving…' : 'Save'}</button>
      </footer>
    </form>
  );
}
