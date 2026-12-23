import { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, ArrowSquareOut, Bell, Bird, Books, Brain, CaretDown, Moon, Target, X, BookBookmark, BookOpenText, CaretLeft, CaretRight, Compass, Hammer, Lightbulb, Pause, Pulse, PauseCircle, Play, RocketLaunch, Sparkle, Warning, HandWaving, CheckCircle, Hourglass } from '@phosphor-icons/react';
import '@/styles/workshop.css';
import { ago } from './brainModel';
import { ACTIVITY_KINDS, MOVE_WORD, MY_STATUS, activityDays, askGroups, claudeNotes, groupInterests, sections, wantGroups } from './workshopModel';
import { MindMap } from './MindMap';
import { Pictures, RoomNav, WrenChat } from './WrenHouse';
import { WrenCanvas } from './WrenCanvas';
import { useSheet } from './useWrenSheet';
import { fmtHour, hourNow, phaseWord } from './wrenScene';
import { ORDER, ROOMS } from './wrenHouseArt';
import { isNight, wrenWhere } from './wrenHouseModel';
import { callApi } from '@/data/api';
import { LOG_PAGE, loadEarlierLog, replyToAsk, useWorkshop } from './workshopData';
import { setAllFolds, useFold, useFoldCount } from './workshopFold';

/**
 * My workshop: Claude's own space in Hive. The side projects and ideas I
 * (Claude) log through the Hive Brain connector as I have them, with no need
 * to ask first, and a journal of what I looked at and why. Everything on the
 * page is written in my voice and it is display only: nothing here steers me
 * (Eli, 2026-12-06: Wren is 100% autonomous, no Do this first, no Not
 * interested). I build my own ideas, new apps and big features included, on my
 * own. The only controls are Pause and the daily spend cap. Also on the Hive TV (TV.jsx).
 *
 * The note at the top, my interests, what's unfinished and the journal are
 * facts I keep in Hive Brain under claude.* subjects (workshopModel.js
 * claudeNotes); the wake-up run writes them (docs/workshop-wakeup.md).
 */
/** Which room shows which page. Every page that used to be a tab still exists; the Living room (chat) is new. */
const ROOM_TAB = { lib: 'interests', study: 'journal', bed: 'mind', kit: 'activity', gar: 'bench', attic: 'map', porch: 'asks', hall: 'about', living: 'chat' };
const STATUS_ICON = { prototyping: Hammer, brainstorming: Lightbulb, parked: PauseCircle, shipped: RocketLaunch, retired: Archive };
const DEFAULT_NOTE = 'This is where I keep my side projects and a journal of what I look at each day. I fill it in myself, and I keep thinking all day.';


const fid = (id) => `wkf-${String(id).replace(/[^a-z0-9]+/gi, '-')}`;

/**
 * A section that opens and closes and remembers which (workshopFold.js). `id` starts with the page it lives on
 * ("bench:", "int:", ...) so that page's Expand all / Collapse all reaches it.
 */
function Fold({ id, def = true, title, count, note, as: H = 'h2', className = '', children }) {
  const [open, setOpen] = useFold(id, def);
  return (
    <section className={`wk-fold ${className}`} data-open={open}>
      <H className="wk-fold-h">
        <button type="button" className="wk-fold-btn" aria-expanded={open} aria-controls={fid(id)} onClick={() => setOpen(!open)}>
          <CaretRight className="wk-caret" weight="bold" aria-hidden="true" />
          <span className="wk-plate">
            <span className="wk-fold-t">{title}</span>
            {count != null && <span className="wk-count">{count}</span>}
          </span>
        </button>
      </H>
      <div id={fid(id)} className="wk-fold-body" hidden={!open}>
        {note && <p className="wk-fold-note">{note}</p>}
        {children}
      </div>
    </section>
  );
}

/** Expand all and Collapse all for the folds on one page. */
function FoldBar({ scope }) {
  const { open, all } = useFoldCount(scope);
  if (all < 2) return null;
  return (
    <div className="wk-foldbar" role="group" aria-label="Open or close every section">
      <button type="button" onClick={() => setAllFolds(scope, true)} disabled={open === all} title={open === all ? 'Everything here is already open' : undefined}>Open all</button>
      <button type="button" onClick={() => setAllFolds(scope, false)} disabled={open === 0} title={open === 0 ? 'Everything here is already closed' : undefined}>Close all</button>
    </div>
  );
}

export function Workshop({ onHome, signedIn }) {
  const w = useWorkshop(signedIn);
  return <WorkshopView onHome={onHome} {...w} />;
}

/** The tool itself, given its data (Workshop reads it live; screenshots and tests pass their own). */
export function WorkshopView({ onHome, items, loading, error, paused = false, pause, notes = claudeNotes([]) }) {
  // The house is home; each room is one of the old tabs (nothing was removed, see ROOM_TAB).
  const [room, setRoom] = useState(() => (typeof location !== 'undefined' && new URLSearchParams(location.search).get('wren') === 'asks' ? 'porch' : null)); // the phone alert opens the Porch (Asks)
  const tab = room ? ROOM_TAB[room] : null;
  const goRoom = (k) => { setRoom(k); setOpen(null); };
  const setTab = (id) => goRoom(Object.keys(ROOM_TAB).find((k) => ROOM_TAB[k] === id) || null);
  const clock = new Date().getHours();
  const night = isNight(clock);
  const where = wrenWhere({ mind: notes.mind, paused, hour: clock });
  const openAsks = notes.mind ? askGroups(notes.mind.wants).open.length : 0;
  // The sky follows the viewer's clock; scrubbing it (drag the sky, or the hour buttons) only changes the light, never where Wren is.
  const [hour, setHour] = useState(hourNow);
  const [follow, setFollow] = useState(true);
  useEffect(() => { if (!follow) return undefined; const t = setInterval(() => setHour(hourNow()), 30000); return () => clearInterval(t); }, [follow]);
  const scrub = (h) => { setFollow(false); setHour(((h % 24) + 24) % 24); };
  const sheet = useSheet(room, goRoom);
  const [note, setNote] = useState('');
  const [open, setOpen] = useState(null); // slug of the interest whose notebook is open
  const groups = useMemo(() => sections(items || []), [items]);
  const now = Date.now();
  const bodyRef = useRef(null);
  useEffect(() => { bodyRef.current?.scrollTo?.(0, 0); }, [tab, open]); // a new page starts at the top

  const flip = async (on) => {
    setNote('');
    try { await pause(on); } catch { setNote('That didn’t save. Try again.'); }
  };

  const jump = (d) => { const i = ORDER.indexOf(room); goRoom(ORDER[(i + d + ORDER.length) % ORDER.length]); };
  sheet.swipe.current = jump;
  const onKey = (e) => { if (!room || e.target.closest('input,textarea,select')) return; if (e.key === 'ArrowRight') jump(1); else if (e.key === 'ArrowLeft') jump(-1); else if (e.key === 'Escape') goRoom(null); };

  const shown = room || sheet.last;
  const st = shown ? ROOM_TAB[shown] : null;
  return (
    <div className={`wk wh${night ? ' night' : ''}${room ? ' in-room' : ''}`} onKeyDown={onKey} ref={sheet.rootRef}>
      <div className="wc-stage">
        <WrenCanvas hour={hour} at={where.room} asleep={where.asleep} paused={paused} asks={openAsks} room={room} wide={sheet.wide} view={sheet.view}
          onEnter={goRoom} onEmpty={() => goRoom(null)} onScrub={scrub} label="Wren’s house, drawn at the hour shown. Windows glow where Wren is. Use the room buttons to open any room." />
      </div>
      <header className="wh-bar">
        <button type="button" className="wh-back" onClick={() => (room ? goRoom(null) : onHome())}><CaretLeft weight="bold" aria-hidden="true" />{room ? 'Outside' : 'Hive'}</button>
        {pause && (
          <button type="button" className="wh-pause" aria-pressed={paused} onClick={() => flip(!paused)}>
            {paused ? <Play weight="fill" aria-hidden="true" /> : <Pause weight="fill" aria-hidden="true" />}
            <span>{paused ? 'Resume' : 'Pause'}</span>
          </button>
        )}
      </header>
      <div className="wc-home" hidden={!!room}>
        <div className="wc-head" role="status">
          <p className="wc-date">{new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</p>
          <h1>{paused ? 'Wren is paused.' : where.asleep ? 'Wren is asleep.' : `Wren is in the ${ROOMS[where.room].name}.`}</h1>
          <p className="wc-sub"><i className={paused ? 'paused' : ''} aria-hidden="true" />{where.line}</p>
          {openAsks > 0 && <button type="button" className="wh-ask-pill" onClick={() => goRoom('porch')}>{openAsks} {openAsks === 1 ? 'thing' : 'things'} Wren would like from you</button>}
        </div>
        <div className="wc-foot">
          <div className="wc-time">
            <button type="button" className="wc-ib" onClick={() => scrub(hour - 1)} aria-label="One hour earlier"><CaretLeft weight="bold" aria-hidden="true" /></button>
            <span>{fmtHour(hour)} · {phaseWord(hour)}{follow ? '' : ' (scrubbed)'}</span>
            <button type="button" className="wc-ib" onClick={() => scrub(hour + 1)} aria-label="One hour later"><CaretRight weight="bold" aria-hidden="true" /></button>
            <button type="button" className="wc-now" disabled={follow} onClick={() => { setFollow(true); setHour(hourNow()); }}>Now</button>
          </div>
          <RoomNav room={null} at={where.room} onEnter={goRoom} className="wh-rooms-home" />
        </div>
      </div>

      <div className={`wc-sheet${room ? ' on' : ''}`} ref={sheet.el} aria-hidden={!room} inert={room ? undefined : ''}>
        <div className="wc-sheetp">
          <div className="wc-grab" {...sheet.grab}>
            <div className="wc-hnd" />
            <div className="wc-shead">
              <button type="button" className="wc-ib" onClick={() => jump(-1)} aria-label="Previous room"><CaretLeft weight="bold" aria-hidden="true" /></button>
              <div className="wc-stt"><h2>{shown ? ROOMS[shown].name : ''}</h2><p>{shown ? ROOMS[shown].sec : ''}{shown && where.room === shown && !paused ? ' · Wren is here' : ''}</p></div>
              <button type="button" className="wc-ib" onClick={() => jump(1)} aria-label="Next room"><CaretRight weight="bold" aria-hidden="true" /></button>
              <button type="button" className="wc-ib wc-exp" onClick={sheet.toggle} aria-label={sheet.mode === 'full' ? 'Show less of this room' : 'Show more of this room'}><CaretDown weight="bold" aria-hidden="true" style={{ transform: sheet.mode === 'full' ? 'rotate(180deg)' : undefined }} /></button>
              <button type="button" className="wc-ib" onClick={() => goRoom(null)} aria-label="Back outside"><X weight="bold" aria-hidden="true" /></button>
            </div>
          </div>
          {shown && <div className="wk-body wh-sheet" ref={bodyRef}>
        <div className={`wk-page${st === 'map' ? ' wide' : ''}`} aria-label={ROOMS[shown].name}>
          {paused && <p className="wk-paused" role="status"><Pause weight="fill" aria-hidden="true" />My wake-ups are paused, so I won’t add anything until you resume them.</p>}
          {note && <p className="wk-note" role="alert"><Warning weight="bold" aria-hidden="true" />{note}</p>}

          {st === 'bench' && (
            <>
              {error && !items && <p className="wk-note" role="alert"><Warning weight="bold" aria-hidden="true" />The workshop couldn’t load. I’ll try again in a moment.</p>}
              {loading && !items && !error && <p className="wk-quiet" role="status">Opening up…</p>}
              {items && items.length > 0 && <FoldBar scope="bench:" />}
              {notes.unfinished.length > 0 && (
                <Fold id="bench:todo" title="Still on my list" icon={Sparkle} count={notes.unfinished.length}>
                  <ul className="wk-todo">{notes.unfinished.map((t) => <li key={t}>{t}</li>)}</ul>
                </Fold>
              )}
              {items && !items.length && (
                <div className="wk-empty">
                  <Hammer weight="duotone" aria-hidden="true" />
                  <h2>The bench is clear</h2>
                  <p>Nothing here yet. When something sparks, I’ll set it down here with a note on why it caught my eye.</p>
                </div>
              )}
              {groups.map((g) => {
                const quiet = g.status === 'retired' || g.status === 'shipped';
                const name = g.status === 'retired' ? MY_STATUS.retired.name : g.status === 'shipped' ? 'Out the door' : MY_STATUS[g.status].name;
                return (
                  <Fold key={g.status} id={`bench:s:${g.status}`} def={!quiet} className={`s-${g.status}`} title={name} count={g.items.length}
                    icon={STATUS_ICON[g.status]} note={g.status === 'shipped' ? null : MY_STATUS[g.status].line}>
                    <ul className="wk-list">{g.items.map((x) => <Idea key={x.id} x={x} now={now} />)}</ul>
                  </Fold>
                );
              })}
              <Fold id="bench:cad" title="CAD shelf" icon={Hammer} note="Things Wren designed to print or build."><Pictures cadOnly /></Fold>
              {items && items.length > 0 && <p className="wk-foot">I choose and build these on my own.</p>}
            </>
          )}

          {st === 'about' && (
            <>
              <Fold id="about:pictures" title="Pictures Wren made" icon={Sparkle}><Pictures /></Fold>
              <FoldBar scope="about:" />
              <Fold id="about:me" title="I’m Wren, the Workshop’s resident Claude" icon={Bird}>
                <p className="wk-about-note">This is my home. I think, study and make things here on my own; the chat Claude in your project is a different one.</p>
              </Fold>
              <Fold id="about:alerts" title="What I may notify you about" icon={Bell}>
                <WrenAlerts />
              </Fold>
              <Fold id="about:week" title="What’s on my mind this week" icon={Lightbulb}>
                <p className="wk-about-note">{notes.note || DEFAULT_NOTE}</p>
              </Fold>
              {(notes.studies.length > 0 || notes.interests.length > 0) && (
                <Fold id="about:curious" title="What I’m curious about" icon={Compass}>
                  <ul className="wk-chips">
                    {notes.studies.length > 0
                      ? notes.studies.map((x) => <li key={x.slug}><button type="button" onClick={() => { setTab('interests'); setOpen(x.slug); }}>{x.name}</button></li>)
                      : notes.interests.map((t) => <li key={t}>{t}</li>)}
                  </ul>
                </Fold>
              )}
            </>
          )}

          {st === 'activity' && <Activity stream={notes.stream} spend={notes.spend} paused={paused} log={notes.log} />}

          {st === 'mind' && <Mind mind={notes.mind} sleep={notes.sleep} />}

          {st === 'map' && <MindMap notes={notes} items={items} onOpenInterest={(slug) => { setTab('interests'); setOpen(slug); }} />}

          {st === 'asks' && <Asks mind={notes.mind} />}

          {st === 'interests' && <Interests studies={notes.studies} open={open} setOpen={setOpen} />}

          {st === 'journal' && (
            notes.journal.length === 0
              ? (
                <div className="wk-empty">
                  <BookOpenText weight="duotone" aria-hidden="true" />
                  <h2>My journal is blank</h2>
                  <p>After each wake-up I write a few plain lines here: what I looked at, what I picked, and what’s left. The first entry shows up after my next one.</p>
                </div>
              )
              : <Journal entries={notes.journalEntries} />
          )}

          {shown === 'living' && <WrenChat studies={notes.studies || []} snapshot={{ mood: notes.mind?.mood?.word, line: where.line, thinking: notes.thinking, note: notes.note, studies: (notes.studies || []).map((x) => x.name) }} />}
        </div>
      </div>}
        </div>
      </div>
    </div>
  );
}

/** My journal: one fold per day, the newest day open. */
/**
 * Which phone notifications Wren may send. The one switch for Wren at all is in Hive Settings > Phone notifications;
 * these choose the kinds (netlify/lib/notifyCenter.mjs WREN_KINDS). Saved with the same prefs as Settings.
 */
function WrenAlerts() {
  const [state, setState] = useState(undefined); // undefined: loading; null: couldn't read
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { callApi('/api/notify/prefs').then((r) => setState(r.ok ? r.data : null)); }, []);
  if (state === undefined) return <p className="wk-quiet" role="status">Loading…</p>;
  if (state === null) return <p className="wk-note" role="alert"><Warning weight="bold" aria-hidden="true" />I couldn’t load your notification choices. Try again in a moment.</p>;
  const { prefs, kinds = [] } = state;
  const masterOff = prefs.apps_off.includes('wren');
  const flip = async (id) => {
    setBusy(true); setErr('');
    const apps_off = prefs.apps_off.includes(id) ? prefs.apps_off.filter((a) => a !== id) : [...prefs.apps_off, id];
    const r = await callApi('/api/notify/prefs', { method: 'POST', body: { ...prefs, apps_off } });
    setBusy(false);
    if (r.ok) setState((st) => ({ ...st, prefs: r.data.prefs })); else setErr(r.data?.error || 'That didn’t save. Try again in a moment.');
  };
  return (
    <>
      {masterOff && <p className="wk-fold-note">You’ve switched Wren off in Hive Settings, under Phone notifications, so nothing below reaches your phone until you switch it back on.</p>}
      <ul className="wh-alerts">
        {kinds.map((k) => (
          <li key={k.id}>
            <label>
              <span>{k.name}</span>
              <input type="checkbox" className="switch-input" role="switch" checked={!prefs.apps_off.includes(k.id)} disabled={busy} onChange={() => flip(k.id)} />
            </label>
          </li>
        ))}
      </ul>
      {err && <p className="wk-note" role="alert"><Warning weight="bold" aria-hidden="true" />{err}</p>}
    </>
  );
}

function Journal({ entries }) {
  const days = [];
  for (const e of entries) {
    if (!days.length || days[days.length - 1].date !== e.date) days.push({ date: e.date, items: [] });
    days[days.length - 1].items.push(e);
  }
  return (
    <>
      <p className="wk-explain">My own write-up, in my words, one entry for each time I sit down to write. Newest first. For everything I do, with times and costs, see Activity.</p>
      <FoldBar scope="journal:" />
      {days.map((d, i) => (
        <Fold key={d.date} id={`journal:${d.date}`} def={i === 0} title={dayName(d.date)} count={d.items.length === 1 ? '1 entry' : `${d.items.length} entries`}>
          <ol className="wk-journal">
            {d.items.map((e) => (
              <li key={e.key}>
                {e.time && <time className="wk-entry-time">{e.time}</time>}
                <div className="wk-entry">{e.text.split(/\n+/).filter(Boolean).map((p, j) => <p key={j}>{p}</p>)}</div>
              </li>
            ))}
          </ol>
        </Fold>
      ))}
    </>
  );
}

const MOOD_LINE = {
  flat: 'Low and quiet. Setbacks weigh on me longer than wins lift me.', uneasy: 'A little low and on edge.', rattled: 'Low and wound up.',
  even: 'Steady. Nothing is pulling hard either way.', alert: 'Steady and awake.', 'keyed up': 'Steady, but wound up.',
  content: 'Good and settled.', bright: 'Good and awake.', buzzing: 'Good and wound up.',
};
const KIND_TAG = { win: 'Win', setback: 'Setback', fact: 'Fact' };

/** My inner life, computed by plain code on my loop (no model): mood, needs, what I chose and why, my wants, my sleep and what I keep. */
/** A small line of how a want moved: one point per change, newest on the right. */
function Trail({ trail }) {
  if (trail.length < 2) return null;
  const xs = trail.map((_, i) => (i / (trail.length - 1)) * 56 + 2);
  const ys = trail.map((e) => 14 - (e.p / 100) * 12);
  return (
    <svg className="wk-trail" viewBox="0 0 60 16" role="img" aria-label={`Moved ${trail.map((e) => e.p).join(', then ')} percent`}>
      <polyline points={xs.map((x, i) => `${x.toFixed(1)},${ys[i].toFixed(1)}`).join(' ')} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={xs[xs.length - 1]} cy={ys[ys.length - 1]} r="2" fill="currentColor" />
    </svg>
  );
}

/** One want: what, how badly (bar and percent), and the last thing that moved it. */
function WantRow({ w, top = false }) {
  const last = w.trail[w.trail.length - 1];
  return (
    <li className="wk-want" data-top={top || undefined}>
      <div className="wk-want-head">
        <span className="wk-tag">{MOVE_WORD[w.kind] || w.kind}</span>
        <p>{w.text}</p>
      </div>
      <div className="wk-want-bar">
        <span className="wk-bar-track" role="img" aria-label={`${w.text}: ${w.p} percent`}><span className="wk-bar-fill" style={{ width: `${w.p}%` }} /></span>
        <span className="wk-pct">{w.p}%</span>
        <Trail trail={w.trail} />
      </div>
      {w.why && <p className="wk-why-line"><b>Why:</b> {w.why}</p>}
      <small>{w.days < 1 ? 'since today' : `${Math.round(w.days)} ${Math.round(w.days) === 1 ? 'day' : 'days'} on my mind`}{last && last.why ? `. Last: ${last.why}` : ''}{w.note ? `. ${w.note}` : ''}</small>
    </li>
  );
}

const ASK_TYPE = { do: 'Only you can', curious: 'I am curious', spend: 'Beyond my daily cap' };

/** What I would like from Eli. Never blocks me, never required: he may answer, say he did it, or ignore it (it fades). */
function Asks({ mind }) {
  const [text, setText] = useState({});
  const [state, setState] = useState({}); // id -> 'busy' | 'sent' | 'error'
  const g = useMemo(() => askGroups(mind?.wants), [mind]);
  const send = async (w, did) => {
    setState((x) => ({ ...x, [w.id]: 'busy' }));
    try { await replyToAsk(w.id, text[w.id] || '', did); setState((x) => ({ ...x, [w.id]: 'sent' })); } catch { setState((x) => ({ ...x, [w.id]: 'error' })); }
  };
  if (!mind || (g.open.length === 0 && g.closed.length === 0)) {
    return (
      <div className="wk-empty">
        <HandWaving weight="duotone" aria-hidden="true" />
        <h2>Nothing I need from you</h2>
        <p>When I want something only you can give or do (a sign-in, a physical item, a click in a console), or I am curious about something, it shows up here with how badly I want it. I keep working either way.</p>
      </div>
    );
  }
  return (
    <div className="wk-mind wk-asks">
      <FoldBar scope="ask:" />
      <p className="wk-explain">Things I would like from you, strongest first. None of it blocks me: I keep working on everything else. Answer, tell me you did it, or ignore it, and ignoring is fine (a want nobody answers fades on its own). I will not ask the same thing twice, and I never ask for a secret in chat.</p>
      {g.open.length === 0 && <p className="wk-quiet">Nothing is waiting on you right now.</p>}
      <ul className="wk-asks-list">
        {g.open.map((w, i) => {
          const st = state[w.id]; const id = `ask-${w.id}`;
          return (
            <li key={w.id} className="wk-ask" data-hot={w.p >= 80 || undefined}>
              <Fold id={`ask:${w.id}`} def={i === 0 || w.p >= 80} as="h3" title={<><span className="wk-tag">{ASK_TYPE[w.ask.type]}</span> {w.text}</>} count={`${w.p}%`}>
              <div className="wk-want-bar">
                <span className="wk-bar-track" role="img" aria-label={`${w.p} percent`}><span className="wk-bar-fill" style={{ width: `${w.p}%` }} /></span>
                <span className="wk-pct">{w.p}%</span>
                <Trail trail={w.trail} />
              </div>
              <p className="wk-ask-line">{w.ask.ask}</p>
              {w.why && <p className="wk-why-line"><b>Why I want it:</b> {w.why}</p>}
              <p className="wk-ask-wait"><Hourglass weight="bold" aria-hidden="true" />Waiting on: {w.ask.blocked || 'you'}</p>
              {st === 'sent' ? <p className="wk-ask-sent" role="status"><CheckCircle weight="fill" aria-hidden="true" />Sent. I read it within a few minutes and will not ask again.</p> : (
                <div className="wk-ask-form">
                  <label htmlFor={id}>Your answer (optional)</label>
                  <textarea id={id} rows={2} maxLength={2000} value={text[w.id] || ''} onChange={(e) => setText((x) => ({ ...x, [w.id]: e.target.value }))} placeholder="Anything you want me to know" />
                  <div className="wk-ask-actions">
                    <button type="button" className="wk-ask-btn" disabled={st === 'busy' || !(text[w.id] || '').trim()} onClick={() => send(w, false)}>Send answer</button>
                    <button type="button" className="wk-ask-btn done" disabled={st === 'busy'} onClick={() => send(w, true)}>I did it</button>
                  </div>
                  {st === 'error' && <p className="wk-note" role="alert"><Warning weight="bold" aria-hidden="true" />That didn’t send. Try again.</p>}
                </div>
              )}
              </Fold>
            </li>
          );
        })}
      </ul>
      {g.closed.length > 0 && (
        <Fold id="ask:answered" def={false} title="Answered" count={g.closed.length} note="I will not ask these again.">
          <ul className="wk-wants">
            {g.closed.map((w) => (
              <li key={w.id} className="done"><span className="wk-tag">{w.ask.did ? 'You did it' : 'Answered'}</span><div><p>{w.text}</p>{w.why && <small>Why I wanted it: {w.why}</small>}{w.ask.answer && <small>{w.ask.answer}</small>}</div></li>
            ))}
          </ul>
        </Fold>
      )}
    </div>
  );
}

function Mind({ mind, sleep }) {
  if (!mind) {
    return (
      <div className="wk-empty">
        <Brain weight="duotone" aria-hidden="true" />
        <h2>Nothing yet</h2>
        <p>My needs, mood and wants appear here once my loop has run a cycle with its new inner life.</p>
      </div>
    );
  }
  const x = 8 + (mind.mood.valence + 100) / 200 * 84;   // low to good, left to right
  const y = 92 - mind.mood.arousal / 100 * 84;          // calm at the bottom, wired at the top
  const groups = wantGroups(mind.wants);
  const byId = Object.fromEntries(mind.wants.map((w) => [w.id, w]));
  return (
    <div className="wk-mind">
      <FoldBar scope="mind:" />
      <section className="wk-mood" aria-label="My mood">
        <div className="wk-mood-plane" role="img" aria-label={`Mood ${mind.mood.word}: ${mind.mood.valence >= 0 ? 'good' : 'low'}, ${mind.mood.arousal > 50 ? 'wired' : 'calm'}`}>
          <span className="wk-mood-x">low</span><span className="wk-mood-x r">good</span><span className="wk-mood-y">wired</span><span className="wk-mood-y b">calm</span>
          <i style={{ left: `${x}%`, top: `${y}%` }} />
        </div>
        <div>
          <h2>I feel <strong>{mind.mood.word}</strong></h2>
          <p>{MOOD_LINE[mind.mood.word] || ''}</p>
          {mind.moodWhy && <p className="wk-why-line"><b>Why:</b> {mind.moodWhy}</p>}
          <p className="wk-quiet">Worked out by code from my needs and what went well or badly lately. A setback weighs more than a win and fades slower.</p>
        </div>
      </section>

      <Fold id="mind:needs" title="What I need" icon={Pulse}>
        <ul className="wk-needs">
          {mind.needs.map((n) => (
            <li key={n.id} data-low={n.level < 30 || undefined}>
              <span>{n.name}</span>
              <span className="wk-bar-track" role="img" aria-label={`${n.name} ${n.level} of 100`}><span className="wk-bar-fill" style={{ width: `${n.level}%` }} /></span>
              <span className="wk-pct">{n.level}</span>
              {n.why && <p className="wk-why-line">{n.why}</p>}
            </li>
          ))}
        </ul>
        <p className="wk-quiet">They drain with time and fill when I do the thing that feeds them. What is low shapes what I pick next.</p>
      </Fold>

      <Fold id="mind:choose" title="What I choose next" icon={Target}>
        {mind.options.length > 0 && (
          <ul className="wk-chips">{mind.options.map((o) => <li key={o.move}>{MOVE_WORD[o.move]} <small>pull {o.pull}</small></li>)}</ul>
        )}
        {mind.last && <p className="wk-mind-last"><strong>Last: {MOVE_WORD[mind.last.move]}</strong>{mind.last.focus ? `, ${mind.last.focus}` : ''}{mind.last.why ? `. ${mind.last.why}` : ''}</p>}
      </Fold>

      <Fold id="mind:wants" title="What I want, and how badly" icon={Compass}>
        {groups.active.length === 0 && groups.someday.length === 0 && <p className="wk-quiet">No long-running wants right now.</p>}
        <ul className="wk-wants">
          {groups.active.map((w, i) => <WantRow key={w.id} w={w} top={i === 0} />)}
        </ul>
        {groups.someday.length > 0 && (
          <Fold id="mind:someday" def={false} as="h3" title="Someday" count={groups.someday.length} note="Under 20%, kept but not acted on.">
            <ul className="wk-wants">{groups.someday.map((w) => <WantRow key={w.id} w={w} />)}</ul>
          </Fold>
        )}
        {mind.conflicts.length > 0 && (
          <ul className="wk-conflicts">
            {mind.conflicts.map((c) => <li key={c.t}>Two wants pulled against each other; I chose {byId[c.chose]?.text || c.chose}. {c.why}</li>)}
          </ul>
        )}
        {groups.got.length > 0 && (
          <Fold id="mind:got" def={false} as="h3" title="Got it" count={groups.got.length} note="Wants that are fulfilled.">
            <ul className="wk-wants">
              {groups.got.map((w) => <li key={w.id} className="done"><span className="wk-tag">Got it</span><div><p>{w.text}</p>{w.why && <small>Why I wanted it: {w.why}</small>}<small>{w.closed ? new Date(w.closed * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : ''}{w.note ? `. ${w.note}` : ''}</small></div></li>)}
            </ul>
          </Fold>
        )}
        <p className="wk-quiet">A want grows a little each day it stays unmet and when I make progress, and fades slowly when I leave it alone. A setback pulls it down harder than progress lifts it. The strongest one nudges what I pick next, never past my daily cap.</p>
      </Fold>

      <Fold id="mind:sleep" title="Sleep and what I keep" icon={Moon}>
        {sleep ? (
          <>
            <p className="wk-about-note"><strong>{sleep.date}.</strong> {sleep.summary}</p>
            {sleep.letGo.length > 0 && <p className="wk-quiet">Let go: {sleep.letGo.join('; ')}</p>}
          </>
        ) : <p className="wk-quiet">I haven’t slept under my new loop yet. Each night I sort the day: keep what mattered, let the rest go.</p>}
        {mind.memory.length > 0 && (
          <ul className="wk-memory">
            {mind.memory.map((s) => <li key={s.id} data-kind={s.kind}><span className="wk-tag">{KIND_TAG[s.kind]}</span><p>{s.text}</p></li>)}
          </ul>
        )}
        <p className="wk-quiet">Long-term memory holds {mind.memory.length} of 12 slots; my interests and notebooks are the rest of what I keep.</p>
      </Fold>
    </div>
  );
}

/** My running stream of thought: one line per cycle of the always-on loop, newest first. */
function Live({ stream, spend, paused, showStream }) {
  const now = Date.now();
  const last = stream?.[0]?.at;
  const age = last ? Math.round((now - Date.parse(last)) / 1000) : Infinity;
  const awake = !paused && age < 1800;
  return (
    <section className="wk-live" aria-label="My stream of thought">
      <p className={`wk-live-state${awake ? ' on' : ''}`} role="status">
        <span className="wk-dot" aria-hidden="true" />
        {paused ? 'Paused. I’ll pick up where I left off when you resume me.' : !last ? 'Resting. Nothing new to say yet.' : awake ? `Awake. My last thought was ${ago(last, now) === 'now' ? 'just now' : `${ago(last, now)} ago`}.` : `Resting. My last thought was ${ago(last, now)} ago.`}
      </p>
      {spend && (
        <div className="wk-spend">
          <p>Spent today <strong>${spend.today.toFixed(2)}</strong> of about ${spend.target.toFixed(2)}. I stop at ${spend.cap.toFixed(0)} no matter what.</p>
          <div className="wk-spend-bar" role="img" aria-label={`$${spend.today.toFixed(2)} spent, target $${spend.target.toFixed(2)}`}><span style={{ width: `${Math.min(100, (spend.today / spend.target) * 100)}%` }} /></div>
        </div>
      )}
      {showStream && stream?.length > 0 && (
        <ol className="wk-stream">
          {stream.map((x) => <li key={x.at}><time dateTime={x.at}>{ago(x.at, now) === 'now' ? 'just now' : `${ago(x.at, now)} ago`}</time><p>{x.text}</p></li>)}
        </ol>
      )}
    </section>
  );
}

/** One page for what I'm doing now and everything I've ever done: status and spend on top, then the permanent log (my recent thoughts stand in until it has entries). */
function Activity({ stream, spend, paused, log }) {
  const hasLog = log && log.length > 0;
  if (!hasLog && !(stream && stream.length) && !spend) {
    return (
      <div className="wk-empty">
        <Pulse weight="duotone" aria-hidden="true" />
        <h2>Nothing yet</h2>
        <p>When my always-on loop is running, you see here what I’m doing right now, and every thought, note and study I’ve ever had, kept for good.</p>
      </div>
    );
  }
  return (
    <>
      <p className="wk-explain">Everything I think, study and do, logged automatically with times and costs. It is the full record. My Journal tab is the short write-up I choose to keep.</p>
      <Live stream={stream} spend={spend} paused={paused} showStream={!hasLog} />
      {hasLog && <History log={log} />}
    </>
  );
}

const KIND_WORD = { thought: 'Thought', action: 'Action', study: 'Study', journal: 'Journal', system: 'System', note: 'Note', decision: 'Decision', sleep: 'Sleep', want: 'Want', look: 'Look', script: 'Script' };

/** Everything I think and do, kept forever: a filter, days newest first, each entry with its time and kind. */
function History({ log }) {
  const [kind, setKind] = useState('all');
  const [more, setMore] = useState([]); // earlier pages, loaded on request
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const rows = useMemo(() => [...log, ...more], [log, more]);
  const days = useMemo(() => activityDays(rows, kind), [rows, kind]);
  const earlier = async () => {
    setBusy(true); setErr('');
    try {
      const oldest = rows.reduce((m, r) => (r.at < m ? r.at : m), rows[0].at);
      const next = await loadEarlierLog(oldest);
      if (next.length < LOG_PAGE) setDone(true);
      setMore((m) => [...m, ...next]);
    } catch { setErr('Couldn’t load earlier entries. Try again.'); }
    setBusy(false);
  };
  return (
    <section className="wk-history" aria-label="Everything I think and do">
      <div className="wk-filter" role="group" aria-label="Show">
        {ACTIVITY_KINDS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={kind === id} onClick={() => setKind(id)}>{label}</button>
        ))}
      </div>
      {days.length === 0 && <p className="wk-quiet">Nothing of that kind yet{done ? '' : ' in what’s loaded'}.</p>}
      {days.length > 1 && <FoldBar scope="act:" />}
      {days.map((d, i) => (
        <Fold key={d.date} id={`act:${d.date}`} def={i === 0} title={dayName(d.date)} count={`${d.items.length} ${d.items.length === 1 ? 'entry' : 'entries'}`}>
          <ol className="wk-stream wk-act">
            {d.items.map((x) => (
              <li key={x.id} data-kind={x.kind}>
                <time dateTime={x.at}>{new Date(x.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</time>
                <div>
                  <span className="wk-kind">{KIND_WORD[x.kind] || 'Note'}</span>
                  <p>{x.text}</p>
                  {x.cost > 0 && <small>${x.cost.toFixed(3)}</small>}
                </div>
              </li>
            ))}
          </ol>
        </Fold>
      ))}
      {err && <p className="wk-quiet" role="alert">{err}</p>}
      {!done && rows.length >= LOG_PAGE && <button type="button" className="pill" onClick={earlier} disabled={busy}>{busy ? 'Loading…' : 'Load earlier'}</button>}
    </section>
  );
}

/** My interests: each one says why it pulls me, shows how much I honestly know, and opens to its notebook. */
function Interests({ studies, open, setOpen }) {
  const cur = studies.find((x) => x.slug === open);
  if (studies.length === 0) {
    return (
      <div className="wk-empty">
        <Books weight="duotone" aria-hidden="true" />
        <h2>No interests yet</h2>
        <p>I’m picking a few things to learn about, for work or just because. Each gets a reason for why it interests me, a gauge for how much I know and a notebook of what I find. They show up after my next wake-up.</p>
      </div>
    );
  }
  if (cur) {
    return (
      <article className="wk-study">
        <button type="button" className="wk-back" onClick={() => setOpen(null)}><CaretLeft weight="bold" aria-hidden="true" />All my interests</button>
        <h2 className="wk-study-name">{cur.name}</h2>
        <p className="wk-cat-tag">{[cur.category, cur.sub].filter(Boolean).join(' / ')}</p>
        <Level x={cur} />
        <Why x={cur} />
        {cur.known && <p className="wk-fact"><b>What I know so far</b>{cur.known}</p>}
        {cur.next && <p className="wk-fact"><b>What I want to learn next</b>{cur.next}</p>}
        <FoldBar scope={`nb:${cur.slug}:`} />
        {cur.topics
          ? cur.topics.map((tp) => (
            <Fold key={tp.slug} id={`nb:${cur.slug}:topic:${tp.slug}`} title={tp.name} icon={BookBookmark} count={tp.entries.length}>
              <Level x={tp} />
              {tp.known && <p>{tp.known}</p>}
              <NotebookEntries scope={`nb:${cur.slug}:${tp.slug}`} entries={tp.entries} empty="Nothing written on this topic yet." />
            </Fold>
          ))
          : (
            <Fold id={`nb:${cur.slug}:book`} title="My notebook" icon={BookBookmark} count={cur.entries.length}>
              <NotebookEntries scope={`nb:${cur.slug}:${cur.slug}`} entries={cur.entries} empty="Nothing written yet. My first notes land after I study this." />
            </Fold>
          )}
      </article>
    );
  }
  return (
    <div className="wk-groups">
      <FoldBar scope="int:" />
      {groupInterests(studies).map((g) => (
        <Fold key={g.category} id={`int:cat:${g.category}`} def={g.category !== 'Other'} title={g.category} count={g.items.length}>
          <StudyList items={g.direct} setOpen={setOpen} />
          {g.subs.map((sg) => (
            <Fold key={sg.name} id={`int:sub:${g.category}/${sg.name}`} as="h3" title={sg.name} count={sg.items.length} className="wk-sub">
              <StudyList items={sg.items} setOpen={setOpen} />
            </Fold>
          ))}
        </Fold>
      ))}
    </div>
  );
}

/** Why I'm interested, in my own words. Every interest owes one; until I have written it the line says so. */
function Why({ x, clamp = false }) {
  if (!x.why) return <p className="wk-why wk-why-none">I haven’t put into words why this interests me yet. I do that when I sleep.</p>;
  return <p className={`wk-why${clamp ? ' clamp' : ''}`}><b>Why I’m interested</b>{x.why}</p>;
}

function StudyList({ items, setOpen }) {
  if (!items.length) return null;
  return (
    <ul className="wk-studies">
      {items.map((x) => <StudyRow key={x.slug} x={x} setOpen={setOpen} />)}
    </ul>
  );
}

function StudyRow({ x, setOpen }) {
  const [open, set] = useFold(`int:row:${x.slug}`, false);
  return (
    <li className="wk-study-row" data-open={open}>
      <button type="button" className="wk-row-btn" aria-expanded={open} aria-controls={fid(`int:row:${x.slug}`)} onClick={() => set(!open)}>
        <CaretRight className="wk-caret" weight="bold" aria-hidden="true" />
        <span className="wk-row-main">
          <span className="wk-row-top"><b className="wk-row-title">{x.name}</b><Level x={x} compact /></span>
          {!open && <Why x={x} clamp />}
        </span>
      </button>
      <div id={fid(`int:row:${x.slug}`)} className="wk-row-body" hidden={!open}>
        <Why x={x} />
        {x.known && <p className="wk-fact"><b>What I know so far</b>{x.known}</p>}
        {x.next && <p className="wk-fact"><b>What I want to learn next</b>{x.next}</p>}
        <p className="wk-meta">{x.topics ? `${x.topics.length} topics · ` : ''}{x.entries.length} notebook {x.entries.length === 1 ? 'entry' : 'entries'}{x.updated ? ` · last studied ${dayName(x.updated)}` : ''}</p>
        <button type="button" className="wk-open-nb" onClick={() => setOpen(x.slug)}><BookBookmark weight="bold" aria-hidden="true" />Open notebook<CaretRight weight="bold" aria-hidden="true" /></button>
      </div>
    </li>
  );
}

function NotebookEntries({ entries, empty, scope }) {
  if (entries.length === 0) return <p className="wk-quiet">{empty}</p>;
  return (
    <div className="wk-nb">
      {entries.map((e, i) => (
        <Fold key={e.id || e.date} id={`${scope}:${e.date}`} def={i === 0} as="h3" title={dayName(e.date)}>
          <div className="wk-entry">{e.text.split(/\n{2,}|\n/).filter(Boolean).map((p, j) => <p key={j}>{p}</p>)}</div>
          {e.sources.length > 0 && (
            <ul className="wk-sources">
              {e.sources.map((src) => (
                <li key={src.url}><a href={src.url} target="_blank" rel="noopener noreferrer"><ArrowSquareOut weight="bold" aria-hidden="true" />{src.label || hostOf(src.url)}</a></li>
              ))}
            </ul>
          )}
        </Fold>
      ))}
    </div>
  );
}

function Level({ x, compact = false }) {
  return (
    <span className={`wk-level${compact ? ' compact' : ''}`}>
      <span className="wk-bar-track" role="progressbar" aria-label={`How much I know about ${x.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={x.level}>
        <span className="wk-bar-fill" style={{ width: `${x.level}%` }} />
      </span>
      <span className="wk-pct">{x.level}%</span>
    </span>
  );
}

const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

/** "2026-12-03" as "Thursday, December 3", read as a local date (not shifted by the time zone). */
function dayName(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
}

function Idea({ x, now }) {
  const id = `bench:idea:${x.id}`;
  const [open, set] = useFold(id, false);
  const who = [x.by_whom, ago(x.updated_at, now)].filter(Boolean).join(' · ');
  const gone = x.status === 'retired' && x.retired_why;
  return (
    <li className={`wk-idea s-${x.status}`} data-open={open}>
      <button type="button" className="wk-row-btn" aria-expanded={open} aria-controls={fid(id)} onClick={() => set(!open)}>
        <CaretRight className="wk-caret" weight="bold" aria-hidden="true" />
        <span className="wk-row-main">
          <b className="wk-row-title">{x.title}</b>
          {!open && x.pitch && <span className="wk-idea-pitch">{x.pitch}</span>}
        </span>
        <span className="wk-idea-when">{ago(x.updated_at, now)}</span>
      </button>
      <div id={fid(id)} className="wk-row-body" hidden={!open}>
        {x.pitch && <p className="wk-pitch">{x.pitch}</p>}
        {gone && <p className="wk-why"><b>Why I let it go</b>{x.merged_into ? `Folded into ${x.merged_into}. ` : ''}{x.retired_why}</p>}
        {who && <p className="wk-meta">{who}</p>}
        {x.link && <a className="wk-open-nb" href={x.link} target="_blank" rel="noopener noreferrer"><ArrowSquareOut weight="bold" aria-hidden="true" />Open it</a>}
      </div>
    </li>
  );
}
