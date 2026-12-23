import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowClockwise, CalendarBlank, CaretDown, CaretLeft, CaretRight, FunnelSimple, MagnifyingGlass, NotePencil, Plus, Sparkle, Trash, UsersThree, Warning, X } from '@phosphor-icons/react';
import '@/styles/calendar.css';
import { callApi } from '@/data/api';
import { OPEN_ACCOUNT } from '@/components/board/bits';
import { iso, parseDate, startOf } from '@/lib/dates';
import { AppShell, ASK_EVENT, DetailSheet, Module, Row, ShellButton, useListView, wantsAssistant } from './shell';
import { Agenda, MonthGrid, TimeGrid } from './CalendarViews';
import { DayDial } from './CalendarDial';
import { folksEvents } from './folksModel';
import { linkGoogle, loginToOffer } from './googleLink';
import {
  accountsIn, colorOf, conflictsIn, fetchRange, fetchView, formFor, formFromQuick, freeTogether, minLabel, parseQuick, payloadOf,
  peopleIn, rangeFor, spanLabel, stepAnchor, toInput, viewTitle,
} from './calendarModel';
import { guessProject } from './tasksModel';

/**
 * Calendar: every Google calendar from the accounts you linked in Settings,
 * in the redesign shell (docs/redesign-shell.md). The day is a 24-hour dial
 * (CalendarDial.jsx); Week and Month are the view switch; the List switch is
 * the plain agenda. Your own accounts always show; another person's show only
 * when they turned "Household can see this account" on, and only if you ask
 * for the household (netlify/functions/calendar.mjs).
 *
 *  - Type a line in the Ask bar ("lunch Fri 12 with Mom"): a draft card shows
 *    what will be added, then Add, then Undo.
 *  - Drag your own events to move them, or pull the bottom edge to resize, in
 *    Week or the day's Hours.
 *  - "Find a time" lists when everyone you pick is free.
 *  - The last answer is kept on this device, so it opens instantly.
 *
 * The whole view sits in [data-private] (Hive.jsx), so usage tracking never
 * names what's tapped here.
 */
const store = {
  get: (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage may be blocked */ } },
};
const HOUSEHOLD_KEY = 'hive.calendar.household';
const VIEW_KEY = 'hive.calendar.view';
const HOURS_KEY = 'hive.calendar.dayHours';
const CACHE_KEY = 'hive.calendar.cache';
const PICTURE = ['day', 'week', 'month'];
const VIEW_NAMES = { day: 'Day', week: 'Week', month: 'Month' };

const openLinked = () => window.dispatchEvent(new CustomEvent(OPEN_ACCOUNT, { detail: { page: 'gaccounts' } }));
const isNarrow = () => typeof window !== 'undefined' && window.matchMedia?.('(max-width: 700px)').matches;
const ZONE = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return 'UTC'; } };
const FIND_WORDS = /\b(free|find a time|when can|both free|all free)\b/i;

const cacheRead = (key) => { try { return JSON.parse(store.get(CACHE_KEY, '{}'))[key] || null; } catch { return null; } };
const cacheWrite = (key, data) => {
  try {
    const all = JSON.parse(store.get(CACHE_KEY, '{}'));
    all[key] = { at: Date.now(), events: data.events, problems: data.problems, accounts: data.accounts };
    const keep = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, 14);
    store.set(CACHE_KEY, JSON.stringify(Object.fromEntries(keep)));
  } catch { /* cache is a nicety */ }
};

export function Calendar({ onHome, signedIn, loginEmail = '' }) {
  const list = useListView('calendar');
  const [pic, setPic] = useState(() => { const v = store.get(VIEW_KEY, ''); return PICTURE.includes(v) ? v : (isNarrow() ? 'day' : 'week'); });
  const view = list.on ? 'agenda' : pic;
  const [hours, setHours] = useState(() => store.get(HOURS_KEY, '0') === '1'); // the day as a time grid instead of the dial
  const [anchor, setAnchor] = useState(() => startOf(new Date()));
  const [household, setHousehold] = useState(() => store.get(HOUSEHOLD_KEY, '1') !== '0');
  const [hidden, setHidden] = useState(() => new Set());
  const [sheet, setSheet] = useState(null); // { event } to edit, { look } to look at, { day } or { prefill } to add
  const [note, setNote] = useState(null); // { text, undo? }
  const [draft, setDraft] = useState(null); // what the Ask bar would add, before it's added
  const [adding, setAdding] = useState(false);
  const [finder, setFinder] = useState(false);
  const [narrow, setNarrow] = useState(isNarrow);
  const [linked, setLinked] = useState(null); // the linked Google accounts, shared with every tool
  const [panel, setPanel] = useState(() => !isNarrow()); // the accounts / household / find-time row
  const [skipped, setSkipped] = useState(() => store.get('hive.calendar.skipLogin', '') === loginEmail);
  const live = useRef(true);
  // Good news fades after a while (the Undo stays long enough to use); problems stay until dismissed.
  useEffect(() => { if (!note || note.bad) return undefined; const t = setTimeout(() => setNote((n) => (n === note ? null : n)), note.undo ? 12000 : 6000); return () => clearTimeout(t); }, [note]);
  const jumpRef = useRef(null);
  useEffect(() => () => { live.current = false; }, []);
  useEffect(() => {
    const m = window.matchMedia?.('(max-width: 700px)');
    if (!m) return undefined;
    const on = () => setNarrow(m.matches);
    m.addEventListener?.('change', on);
    return () => m.removeEventListener?.('change', on);
  }, []);

  const { days } = useMemo(() => rangeFor(view, anchor), [view, anchor]);
  const { from, to } = useMemo(() => fetchRange(view, anchor), [view, anchor]);
  const cacheKey = `${household ? 'h' : 'm'}:${from}:${to}`;
  const [state, setState] = useState(() => { const c = cacheRead(cacheKey); return c ? { loading: true, stale: true, ...c } : { loading: true }; });

  const load = useCallback(async () => {
    const r = await callApi(`/api/calendar?from=${from}&to=${to}${household ? '&household=1' : ''}`);
    if (!live.current) return;
    if (r.ok) { setState({ loading: false, ...r.data }); cacheWrite(cacheKey, r.data); prefetch(); }
    else setState((s) => ({ ...s, loading: false, error: r.data?.error || 'The calendar couldn’t load. Try again.' }));
  }, [from, to, household, cacheKey]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Quietly fetch the next and previous stretch, so stepping through time is instant. */
  const prefetch = () => {
    const fv = fetchView(view);
    for (const dir of [1, -1]) {
      const r = rangeFor(fv, stepAnchor(fv, anchor, dir));
      const key = `${household ? 'h' : 'm'}:${r.from}:${r.to}`;
      const hit = cacheRead(key);
      if (hit && Date.now() - hit.at < 5 * 60 * 1000) continue;
      callApi(`/api/calendar?from=${r.from}&to=${r.to}${household ? '&household=1' : ''}`).then((x) => { if (x.ok) cacheWrite(key, x.data); });
    }
  };
  useEffect(() => {
    if (!signedIn) return;
    const c = cacheRead(cacheKey);
    setState(c ? { loading: true, stale: true, ...c } : (s) => ({ ...s, loading: true, stale: false, error: undefined }));
    load();
  }, [signedIn, load, cacheKey]);

  useEffect(() => {
    if (!signedIn) return;
    callApi('/api/google/accounts').then((r) => { if (live.current && r.ok) setLinked(r.data.accounts || []); });
  }, [signedIn]);
  const startLink = async (hint) => {
    const r = await linkGoogle(hint);
    if (!r.ok && live.current) setNote({ text: r.error, bad: true });
  };

  // Birthdays and other dates kept in Folks show here too, read-only; the legend can switch them off.
  const [folks, setFolks] = useState(null);
  useEffect(() => {
    if (!signedIn) return;
    callApi('/api/folks').then((r) => { if (live.current && r.ok) setFolks({ people: r.data.people, dates: r.data.dates }); });
  }, [signedIn]);
  const googleEvents = useMemo(() => state.events || [], [state.events]);
  const all = useMemo(() => (folks ? [...googleEvents, ...folksEvents(folks.people, folks.dates, from, to)] : googleEvents), [googleEvents, folks, from, to]);
  const events = useMemo(() => all.filter((e) => !hidden.has(e.accountId) && !e.declined), [all, hidden]);
  const conflicts = useMemo(() => conflictsIn(events), [events]);
  const legend = useMemo(() => accountsIn(all), [all]);
  const today = iso(startOf(new Date()));
  const showsToday = days.some((d) => iso(d) === today);
  const noAccounts = signedIn && !state.loading && !state.error && state.accounts === 0 && !accountsIn(googleEvents).length;
  const canWrite = signedIn && !noAccounts;
  const offer = linked && !skipped ? loginToOffer(linked, loginEmail) : '';
  const hideOffer = () => { store.set('hive.calendar.skipLogin', loginEmail); setSkipped(true); };

  const toggle = (id) => setHidden((h) => { const n = new Set(h); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const flip = () => setHousehold((v) => { store.set(HOUSEHOLD_KEY, v ? '0' : '1'); return !v; });
  const go = (v) => { if (v === 'agenda') { list.set(true); return; } store.set(VIEW_KEY, v); setPic(v); list.set(false); };
  const setDayHours = (v) => { store.set(HOURS_KEY, v ? '1' : '0'); setHours(v); };
  const step = (dir) => setAnchor((a) => stepAnchor(view, a, dir));
  const goToday = () => setAnchor(startOf(new Date()));
  const jumpTo = (v) => { if (v) setAnchor(startOf(parseDate(v))); };
  const showDay = (d) => { setAnchor(startOf(d)); go('day'); };
  const open = (e) => { if (e.mine && e.canWrite && e.accountId !== 'folks') setSheet({ event: e }); else setSheet({ look: e }); };

  /** A new event at a time you picked on the dial or in the grid. */
  const createAt = (day, min, dur = 60) => {
    const s = new Date(day); s.setHours(0, min, 0, 0);
    const e = new Date(s); e.setMinutes(e.getMinutes() + dur);
    setSheet({ prefill: { ...formFor(null, day), start: toInput(s), end: toInput(e) } });
  };

  /** Optimistic move or resize: show it now, tell Google, put it back if Google says no. */
  const move = async (event, form) => {
    const before = state.events;
    const s = new Date(form.start), f = new Date(form.end);
    const patch = { start: iso(s) + 'T' + toInput(s).slice(11) + ':00', end: iso(f) + 'T' + toInput(f).slice(11) + ':00' };
    setState((st) => ({ ...st, events: (st.events || []).map((x) => (x.key === event.key ? { ...x, ...patch } : x)) }));
    const r = await callApi('/api/calendar/events', { method: 'PATCH', body: { accountId: event.accountId, calendarId: event.calendarId, eventId: event.id, ...payloadOf(form, ZONE()) } });
    if (!live.current) return;
    if (r.ok) { setNote({ text: `Moved “${event.title}” to ${minLabel(s.getHours() * 60 + s.getMinutes())}.` }); load(); }
    else { setState((st) => ({ ...st, events: before })); setNote({ text: r.data?.error || 'Couldn’t move that. It’s back where it was.', bad: true }); }
  };

  /* The Ask bar: "find a time" opens Free together; a line with a name becomes a draft to add. */
  const onAsk = (text) => {
    setNote(null);
    if (FIND_WORDS.test(text) && peopleIn(events).length > 1) { setFinder(true); setDraft(null); return; }
    if (wantsAssistant(text)) return false; // a question: Ask Hive answers it
    const parsed = parseQuick(text, new Date());
    if (!parsed.title) { setSheet({ prefill: formFromQuick(parsed) }); return; }
    setDraft({ text, parsed });
  };
  const askHive = (text) => { setDraft(null); window.dispatchEvent(new CustomEvent(ASK_EVENT, { detail: { app: 'calendar', text } })); };
  const addDraft = async () => {
    const parsed = draft?.parsed;
    if (!parsed?.title || adding) return;
    setAdding(true);
    const cals = await callApi('/api/calendar/calendars');
    const accts = cals.ok ? (cals.data.accounts || []).filter((x) => x.calendars.length) : [];
    const form = formFromQuick(parsed);
    if (!live.current) return;
    if (!accts.length) { setAdding(false); setDraft(null); setSheet({ prefill: form }); return; }
    // File it in the calendar it belongs to ("GLXY show", "dentist" → Household): Claude's pick, else a name match, else the first primary.
    const all = accts.flatMap((x) => x.calendars.map((c) => ({ id: `${x.id}|${c.id}`, name: c.name })));
    let chosen = null;
    if (all.length > 1) {
      const r = await callApi('/api/smart-add', { method: 'POST', body: { kind: 'pick', text: draft.text, options: all } }).catch(() => null);
      chosen = r?.ok && all.some((o) => o.id === r.data?.id) ? r.data.id : guessProject(parsed.title || draft.text, all);
      if (!live.current) return;
    }
    const [pickA, pickC] = chosen ? chosen.split('|') : [];
    const a = accts.find((x) => x.id === pickA) || accts[0];
    const cal = a.calendars.find((c) => c.id === pickC) || a.calendars.find((c) => c.primary) || a.calendars[0];
    const r = await callApi('/api/calendar/events', { method: 'POST', body: { accountId: a.id, calendarId: cal.id, ...payloadOf(form, ZONE()) } });
    if (!live.current) return;
    setAdding(false);
    if (!r.ok) { setNote({ text: r.data?.error || 'Couldn’t add that. Try again.', bad: true }); return; }
    setDraft(null);
    const undo = async () => {
      await callApi('/api/calendar/events', { method: 'DELETE', body: { accountId: a.id, calendarId: cal.id, eventId: r.data.id } });
      setNote({ text: 'Removed.' }); load();
    };
    setNote({ text: `Added “${form.title}” to ${chosen ? cal.name : a.email}.`, undo });
    load();
  };

  /* Keyboard */
  useEffect(() => {
    const on = (e) => {
      const t = e.target;
      if (e.metaKey || e.ctrlKey || e.altKey || t.closest?.('input, textarea, select, [role="dialog"]')) return;
      const k = e.key.toLowerCase();
      const map = { d: () => go('day'), w: () => go('week'), m: () => go('month'), a: () => go('agenda'), l: () => list.set(!list.on), t: goToday, h: flip, f: () => setFinder((v) => !v), arrowleft: () => step(-1), arrowright: () => step(1), j: () => step(1), k: () => step(-1), n: () => canWrite && setSheet({ day: startOf(new Date()) }), '/': () => document.getElementById('hs-ask-calendar')?.focus() };
      if (map[k]) { e.preventDefault(); map[k](); }
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, canWrite, list.on]);

  const title = viewTitle(view, anchor, days, narrow);
  const people = useMemo(() => peopleIn(events), [events]);
  const ready = signedIn && !noAccounts && (state.events || state.problems);
  const dial = view === 'day' && !hours;

  return (
    <AppShell
      app="calendar" onHome={onHome} className="cal"
      list={{ ...list, objectLabel: VIEW_NAMES[pic] }}
      actions={signedIn && !noAccounts ? (
        <>
          <ShellButton icon={FunnelSimple} label={`Calendars and household${hidden.size ? `, ${legend.length - hidden.size} of ${legend.length} shown` : ''}`} pressed={panel} onClick={() => setPanel((v) => !v)} />
          <ShellButton icon={ArrowClockwise} label={state.loading ? 'Checking for changes' : 'Refresh'} onClick={load} />
        </>
      ) : null}
      ask={canWrite ? { placeholder: 'Add: lunch Fri 12 with Mom, or ask', onAsk, busy: adding, assist: true, onChanged: load } : undefined}
      fab={canWrite ? { icon: Plus, label: 'Add event', onClick: () => setSheet({ day: showsToday ? new Date() : anchor }) } : undefined}
    >
      {ready && (
        <div className="cal-sub">
          <div className="cal-when">
            <button type="button" className="cal-jump" onClick={() => { const i = jumpRef.current; if (i?.showPicker) i.showPicker(); else i?.focus(); }} aria-label={`${title}. Pick a date`}>
              <CalendarBlank weight="bold" aria-hidden="true" /><span aria-live="polite">{title}</span><CaretDown weight="bold" aria-hidden="true" className="cal-caret" />
            </button>
            <input ref={jumpRef} type="date" className="cal-jumpinput" tabIndex={-1} aria-hidden="true" value={iso(anchor)} onChange={(e) => jumpTo(e.target.value)} />
            <div className="cal-nav" role="group" aria-label="Move through time">
              <button type="button" onClick={() => step(-1)} aria-label="Earlier"><CaretLeft weight="bold" aria-hidden="true" /></button>
              <button type="button" className="cal-today" onClick={goToday} disabled={showsToday && view !== 'month'}>Today</button>
              <button type="button" onClick={() => step(1)} aria-label="Later"><CaretRight weight="bold" aria-hidden="true" /></button>
            </div>
          </div>
          <div className="cal-views" role="group" aria-label="View">
            {PICTURE.map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => go(v)}>{VIEW_NAMES[v]}</button>)}
          </div>
        </div>
      )}

      {ready && panel && (
        <div className="cal-extras">
          <ul className="cal-legend" aria-label="Accounts">
            {legend.map((a) => (
              <li key={a.id}>
                <button type="button" aria-pressed={!hidden.has(a.id)} onClick={() => toggle(a.id)} title={a.mine ? a.email : `${a.owner}: ${a.email}`}>
                  <i style={{ background: colorOf(a.color) }} aria-hidden="true" />{a.mine ? a.email.split('@')[0] : a.owner}
                </button>
              </li>
            ))}
          </ul>
          <div className="cal-tools">
            {people.length > 1 && <button type="button" className="cal-chipbtn" aria-pressed={finder} onClick={() => setFinder((v) => !v)}>Find time</button>}
            <button type="button" className="cal-chipbtn" aria-pressed={household} onClick={flip}><UsersThree weight="bold" aria-hidden="true" />Household</button>
            <button type="button" className="cal-chipbtn" onClick={() => startLink()} aria-label="Link another Google account"><Plus weight="bold" aria-hidden="true" />Account</button>
          </div>
        </div>
      )}

      {!signedIn && <Empty title="Sign in to Hive to see your calendar">It reads the Google accounts you linked, so it needs to know it’s you.</Empty>}
      {signedIn && state.loading && !state.events && <Empty title="Loading…" />}
      {signedIn && state.error && !state.events && <Empty title="The calendar couldn’t load" action={<button type="button" className="hs-btn" onClick={load}>Try again</button>}>{state.error}</Empty>}
      {noAccounts && (
        <Empty
          title="Bring your Google calendars here"
          action={(
            <div className="cal-actions">
              <button type="button" className="hs-btn" onClick={() => startLink(loginToOffer(linked, loginEmail) || undefined)}>{loginEmail ? `Link ${loginEmail}` : 'Link a Google account'}</button>
              {loginEmail && <button type="button" className="hs-btn quiet" onClick={() => startLink()}>Link a different account</button>}
            </div>
          )}
        >
          Link the account you sign in with, and any others. Each one’s calendars show together in its own color. The same accounts work in Tasks and Notes, and you choose, account by account, whether your household sees it.
        </Empty>
      )}

      {ready && (
        <>
          {(draft || note) && (
            <div className="cal-float">
            {draft && (
              <section className="cal-draft hs-card" aria-label="Add this event?">
                <Sparkle weight="fill" aria-hidden="true" className="cal-draft-mark" />
                <button type="button" className="hs-ib cal-draft-x" onClick={() => setDraft(null)} aria-label="Never mind"><X weight="bold" aria-hidden="true" /></button>
                <div className="cal-draft-text">
                  <b>{draft.parsed.title}</b>
                  <small>{draft.parsed.found.length ? draft.parsed.found.join(', ') : 'Today, no time'}</small>
                </div>
                <div className="cal-draft-acts">
                  <button type="button" className="hs-btn" onClick={addDraft} disabled={adding}>{adding ? 'Adding…' : 'Add'}</button>
                  <button type="button" className="hs-btn quiet" onClick={() => { setSheet({ prefill: formFromQuick(draft.parsed) }); setDraft(null); }}><NotePencil weight="bold" aria-hidden="true" />Details</button>
                  <button type="button" className="hs-btn quiet" onClick={() => askHive(draft.text)} aria-label="Not an event: search Hive instead"><MagnifyingGlass weight="bold" aria-hidden="true" />Search</button>
                </div>
              </section>
            )}
            {note && (
              <div className={`cal-note${note.bad ? '' : ' is-ok'}`} role="status">
                {note.bad && <Warning weight="bold" aria-hidden="true" />}
                <span>{note.text}</span>
                {note.undo && <button type="button" onClick={note.undo}>Undo</button>}
                <button type="button" onClick={() => setNote(null)} aria-label="Dismiss"><X weight="bold" aria-hidden="true" /></button>
              </div>
            )}
            </div>
          )}
          {offer && (
            <div className="cal-note is-ok" role="status">
              <span>Also bring in <b>{offer}</b>, the account you sign in to Hive with?</span>
              <button type="button" onClick={() => startLink(offer)}>Link it</button>
              <button type="button" onClick={hideOffer} aria-label="Not now"><X weight="bold" aria-hidden="true" /></button>
            </div>
          )}
          {state.stale && state.loading && <p className="cal-stale">Showing what was here last time. Checking for changes…</p>}
          {(state.problems || []).map((p) => (
            <div className="cal-note" role="status" key={`${p.owner}${p.account}`}>
              <Warning weight="bold" aria-hidden="true" />
              <span>{p.owner ? `${p.owner}: ` : ''}{p.account}. {p.error}</span>
              {!p.owner && <button type="button" onClick={openLinked}>Settings</button>}
            </div>
          ))}
          {finder && <FreeFinder events={events} days={view === 'day' ? rangeFor('week', anchor).days.filter((d) => d >= startOf(anchor)) : days} people={people} onPick={(day, min, dur) => { setFinder(false); createAt(day, min, dur); }} onClose={() => setFinder(false)} />}

          {dial ? (
            <DayDial day={anchor} events={events} conflicts={conflicts} today={today} canWrite={canWrite} onOpen={open} onCreate={createAt}
              onPickDay={(d) => setAnchor(startOf(d))} onStep={step} onHours={() => setDayHours(true)} onFind={() => setFinder(true)} showFind={people.length > 1} />
          ) : (
            <div className={`cal-stage is-${view}`}>
              {view === 'day' && (
                <div className="cal-hoursbar"><button type="button" className="hs-btn quiet" onClick={() => setDayHours(false)}>Back to the dial</button></div>
              )}
              {(view === 'day' || view === 'week') && <TimeGrid days={days} events={events} conflicts={conflicts} today={today} narrow={narrow} onOpen={open} onCreate={canWrite ? createAt : () => {}} onMove={move} />}
              {view === 'month' && <MonthGrid days={days} events={events} anchor={anchor} today={today} onOpen={open} onDay={showDay} />}
              {view === 'agenda' && <Agenda days={days} events={events} conflicts={conflicts} today={today} onOpen={open} />}
            </div>
          )}
        </>
      )}
      {sheet?.look && <EventLook event={sheet.look} onClose={() => setSheet(null)} />}
      {sheet && !sheet.look && <EventSheet {...sheet} onClose={() => setSheet(null)} onDone={(text) => { setSheet(null); setNote({ text }); load(); }} />}
    </AppShell>
  );
}

const DURATIONS = [30, 60, 90, 120];
const durLabel = (m) => (m < 60 ? `${m} min` : `${m / 60} hr`);

/** When everyone you pick is free, for each day in the view. Pick a gap to start an event there. */
function FreeFinder({ events, days, people, onPick, onClose }) {
  const [who, setWho] = useState(() => new Set(people));
  const [minutes, setMinutes] = useState(60);
  const pick = [...who];
  const rows = useMemo(() => days
    .map((d) => ({ d, gaps: pick.length ? freeTogether(events, d, pick, { minutes }) : [] }))
    .filter((r) => r.gaps.length && iso(r.d) >= iso(startOf(new Date()))), [days, events, pick.join('|'), minutes]); // eslint-disable-line react-hooks/exhaustive-deps
  const flip = (p) => setWho((w) => { const n = new Set(w); if (n.has(p)) n.delete(p); else n.add(p); return n; });
  return (
    <section className="cal-finder" aria-label="Find a time">
      <header>
        <h2>Free together</h2>
        <button type="button" onClick={onClose} aria-label="Close"><X weight="bold" aria-hidden="true" /></button>
      </header>
      <div className="cal-pick">
        {people.map((p) => <button key={p || 'me'} type="button" aria-pressed={who.has(p)} onClick={() => flip(p)}>{p || 'You'}</button>)}
        <span aria-hidden="true" className="cal-sep" />
        {DURATIONS.map((m) => <button key={m} type="button" aria-pressed={minutes === m} onClick={() => setMinutes(m)}>{durLabel(m)}</button>)}
      </div>
      {rows.length === 0
        ? <p className="cal-quiet">{pick.length ? 'No shared gap that long in this view. Try a shorter time or another week.' : 'Pick who’s coming.'}</p>
        : (
          <ul>
            {rows.map(({ d, gaps }) => (
              <li key={iso(d)}>
                <b>{d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</b>
                <span>
                  {gaps.map((g) => <button key={g.start} type="button" onClick={() => onPick(d, g.start, Math.min(minutes, g.end - g.start))}>{minLabel(g.start)} to {minLabel(g.end)}</button>)}
                </span>
              </li>
            ))}
          </ul>
        )}
    </section>
  );
}


/** Add an event, or change or delete one on your own calendar, in the shell's rising sheet. */
function EventSheet({ event, day, prefill, onClose, onDone }) {
  const [form, setForm] = useState(() => prefill || formFor(event || null, day));
  const [where, setWhere] = useState(event ? { accountId: event.accountId, calendarId: event.calendarId } : null);
  const [options, setOptions] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sure, setSure] = useState(false);
  const live = useRef(true);
  const formId = useRef(`cal-form-${Math.random().toString(36).slice(2)}`).current;
  useEffect(() => () => { live.current = false; }, []);

  useEffect(() => {
    if (event) return;
    callApi('/api/calendar/calendars').then((r) => {
      if (!live.current) return;
      const accounts = r.ok ? (r.data.accounts || []).filter((a) => a.calendars.length) : [];
      setOptions(accounts);
      const a = accounts[0];
      if (a) setWhere({ accountId: a.id, calendarId: (a.calendars.find((c) => c.primary) || a.calendars[0]).id });
      else if (!r.ok) setErr(r.data?.error || 'Couldn’t load your calendars. Try again.');
    });
  }, [event]);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const send = async (method, body, done) => {
    setBusy(true); setErr('');
    const r = await callApi('/api/calendar/events', { method, body });
    if (!live.current) return;
    setBusy(false);
    if (r.ok) onDone(done); else setErr(r.data?.error || 'Couldn’t save that. Try again.');
  };
  const save = (e) => {
    e.preventDefault();
    if (!where) { setErr('Pick a calendar first.'); return; }
    const body = { ...where, ...payloadOf(form, ZONE()) };
    if (event) send('PATCH', { ...body, eventId: event.id }, 'Event saved.'); else send('POST', body, 'Event added.');
  };
  const choose = (value) => { const [accountId, ...rest] = value.split('|'); setWhere({ accountId, calendarId: rest.join('|') }); };
  const why = !where ? (options?.length === 0 ? 'Link a Google account with a calendar you can add to first.' : 'Pick a calendar first.') : '';

  return (
    <DetailSheet
      app="calendar" title={event ? event.title : 'Add event'} label={event ? 'Edit event' : 'Add event'}
      status={event ? spanLabel(event) + (event.allDay ? '' : `, ${new Date(event.start).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}`) : null}
      onClose={onClose}
      actions={(
        <>
          {event && (sure
            ? <><button type="button" className="hs-btn quiet" onClick={() => setSure(false)}>Keep</button><button type="button" className="hs-btn cal-danger" disabled={busy} onClick={() => send('DELETE', { ...where, eventId: event.id }, 'Event deleted.')}>Delete it</button></>
            : <button type="button" className="hs-btn quiet cal-delete" onClick={() => setSure(true)}><Trash weight="bold" aria-hidden="true" />Delete</button>)}
          <button type="submit" form={formId} className="hs-btn" disabled={busy || !where} title={why || undefined}>{busy ? 'Saving…' : 'Save'}</button>
        </>
      )}
    >
      <form id={formId} className="cal-form" onSubmit={save}>
        <label>Name<input value={form.title} onChange={set('title')} maxLength={300} required autoFocus={!event} /></label>
        <label className="cal-check"><input type="checkbox" checked={form.allDay} onChange={set('allDay')} />All day</label>
        {form.allDay ? (
          <div className="cal-pair">
            <label>First day<input type="date" value={form.startDay} onChange={set('startDay')} required /></label>
            <label>Last day<input type="date" value={form.endDay} min={form.startDay} onChange={set('endDay')} required /></label>
          </div>
        ) : (
          <div className="cal-pair">
            <label>Starts<input type="datetime-local" value={form.start} onChange={set('start')} required /></label>
            <label>Ends<input type="datetime-local" value={form.end} min={form.start} onChange={set('end')} required /></label>
          </div>
        )}
        <label>Where<input value={form.location} onChange={set('location')} maxLength={300} placeholder="Optional" /></label>
        {event ? (
          <p className="cal-which"><i style={{ background: colorOf(event.color) }} aria-hidden="true" />{event.calendar} · {event.account}</p>
        ) : (
          <label>Calendar
            <select value={where ? `${where.accountId}|${where.calendarId}` : ''} onChange={(e) => choose(e.target.value)} disabled={!options?.length}>
              {!options && <option>Loading…</option>}
              {options?.length === 0 && <option value="">No calendar you can add to</option>}
              {options?.map((a) => (
                <optgroup key={a.id} label={a.email}>
                  {a.calendars.map((c) => <option key={c.id} value={`${a.id}|${c.id}`}>{c.name}</option>)}
                </optgroup>
              ))}
            </select>
          </label>
        )}
        {why && !err && options && <p className="cal-why">{why}</p>}
        {err && <p className="cal-err" role="alert">{err}</p>}
      </form>
    </DetailSheet>
  );
}

/** An event you can look at but not change here: someone else's, a read-only calendar, or a date from Folks. */
function EventLook({ event: e, onClose }) {
  const date = new Date(e.allDay ? `${e.start}T00:00` : e.start).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const why = e.accountId === 'folks' ? 'It lives in Folks, so change it there.'
    : !e.mine ? `It’s on ${e.owner}’s calendar. You can look, not change it.`
    : 'This calendar is read-only, so it can’t be changed here.';
  return (
    <DetailSheet app="calendar" title={e.title} status={`${spanLabel(e)}, ${date}`} onClose={onClose}>
      <Module>
        {e.location && <Row title="Where" detail={e.location} />}
        <Row lead={<i className="cal-lookdot" style={{ background: colorOf(e.color) }} />} title={e.calendar || (e.accountId === 'folks' ? 'Folks' : 'Calendar')} detail={[e.mine ? e.account : e.owner, e.mine ? '' : e.account].filter(Boolean).join(' · ') || null} />
      </Module>
      <p className="cal-why">{why}</p>
    </DetailSheet>
  );
}

function Empty({ title, children, action }) {
  return <div className="cal-empty"><h2>{title}</h2>{children ? <p>{children}</p> : null}{action}</div>;
}
