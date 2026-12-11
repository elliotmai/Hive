import { useMemo, useState } from 'react';
import { Archive, ArrowSquareOut, Binoculars, Books, Brain, Moon, Target, BookBookmark, BookOpenText, CaretLeft, CaretRight, Compass, Hammer, Lightbulb, Notebook, Pause, Pulse, PauseCircle, Planet, Play, RocketLaunch, Sparkle, Warning, HandWaving, CheckCircle, Hourglass, TreeStructure } from '@phosphor-icons/react';
import '@/styles/workshop.css';
import { ago } from './brainModel';
import { ACTIVITY_KINDS, MOVE_WORD, MY_STATUS, activityDays, askGroups, claudeNotes, groupInterests, sections, wantGroups } from './workshopModel';
import { MindMap } from './MindMap';
import { LOG_PAGE, loadEarlierLog, replyToAsk, useWorkshop } from './workshopData';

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
const STATUS_ICON = { prototyping: Hammer, brainstorming: Lightbulb, parked: PauseCircle, shipped: RocketLaunch, retired: Archive };
const DEFAULT_NOTE = 'This is where I keep my side projects and a journal of what I look at each day. I fill it in myself, and I keep thinking all day.';

export function Workshop({ onHome, signedIn }) {
  const w = useWorkshop(signedIn);
  return <WorkshopView onHome={onHome} {...w} />;
}

/** The tool itself, given its data (Workshop reads it live; screenshots and tests pass their own). */
export function WorkshopView({ onHome, items, loading, error, paused = false, pause, notes = claudeNotes([]) }) {
  const [tab, setTab] = useState(() => (typeof location !== 'undefined' && new URLSearchParams(location.search).get('wren') === 'asks' ? 'asks' : 'bench')); // the phone alert opens the Asks page
  const openAsks = notes.mind ? askGroups(notes.mind.wants).open.length : 0;
  const [note, setNote] = useState('');
  const [open, setOpen] = useState(null); // slug of the interest whose notebook is open
  const groups = useMemo(() => sections(items || []), [items]);
  const now = Date.now();

  const flip = async (on) => {
    setNote('');
    try { await pause(on); } catch { setNote('That didn’t save. Try again.'); }
  };

  return (
    <div className="wk">
      <header className="wk-sky">
        <div className="wk-bar">
          <button type="button" className="wk-home" onClick={onHome}><CaretLeft weight="bold" aria-hidden="true" />Hive</button>
          {pause && (
            <button type="button" className="wk-pause" aria-pressed={paused} onClick={() => flip(!paused)}>
              {paused ? <Play weight="fill" aria-hidden="true" /> : <Pause weight="fill" aria-hidden="true" />}
              <span className="wk-pause-full">{paused ? 'Resume my wake-ups' : 'Pause my wake-ups'}</span>
              <span className="wk-pause-short">{paused ? 'Resume' : 'Pause'}</span>
            </button>
          )}
        </div>
        <div className="wk-hero">
          <Planet className="wk-planet" weight="duotone" aria-hidden="true" />
          <div className="wk-hero-text">
            <h1>Wren’s workshop</h1>
            {notes.thinking && <p className="wk-thinking"><Binoculars weight="bold" aria-hidden="true" /><span>Thinking about:</span> {notes.thinking}</p>}
          </div>
        </div>
        <div className="wk-tabs" role="tablist" aria-label="Workshop">
          <button type="button" role="tab" aria-selected={tab === 'bench'} onClick={() => setTab('bench')}><Hammer weight="bold" aria-hidden="true" />The bench</button>
          <button type="button" role="tab" aria-selected={tab === 'activity'} onClick={() => setTab('activity')}><Pulse weight="bold" aria-hidden="true" />Activity</button>
          <button type="button" role="tab" aria-selected={tab === 'mind'} onClick={() => setTab('mind')}><Brain weight="bold" aria-hidden="true" />Inner life</button>
          <button type="button" role="tab" aria-selected={tab === 'map'} onClick={() => setTab('map')}><TreeStructure weight="bold" aria-hidden="true" />Mind map</button>
          <button type="button" role="tab" aria-selected={tab === 'asks'} onClick={() => setTab('asks')}><HandWaving weight="bold" aria-hidden="true" />Asks{openAsks > 0 && <span className="wk-badge" aria-label={`${openAsks} open`}>{openAsks}</span>}</button>
          <button type="button" role="tab" aria-selected={tab === 'interests'} onClick={() => { setTab('interests'); setOpen(null); }}><Books weight="bold" aria-hidden="true" />Interests</button>
          <button type="button" role="tab" aria-selected={tab === 'journal'} onClick={() => setTab('journal')}><Notebook weight="bold" aria-hidden="true" />Journal</button>
          <button type="button" role="tab" aria-selected={tab === 'about'} onClick={() => setTab('about')}><Binoculars weight="bold" aria-hidden="true" />About me</button>
        </div>
      </header>

      <div className="wk-body">
        <div className={`wk-page${tab === 'map' ? ' wide' : ''}`}>
          {paused && <p className="wk-paused" role="status"><Pause weight="fill" aria-hidden="true" />My wake-ups are paused, so I won’t add anything until you resume them.</p>}
          {note && <p className="wk-note" role="alert"><Warning weight="bold" aria-hidden="true" />{note}</p>}

          {tab === 'bench' && (
            <>
              {error && !items && <p className="wk-note" role="alert"><Warning weight="bold" aria-hidden="true" />The workshop couldn’t load. I’ll try again in a moment.</p>}
              {loading && !items && !error && <p className="wk-quiet" role="status">Opening up…</p>}
              {notes.unfinished.length > 0 && (
                <section className="wk-minds" aria-label="Still on my list">
                  <div>
                    <h2><Sparkle weight="bold" aria-hidden="true" />Still on my list</h2>
                    <ul className="wk-todo">{notes.unfinished.map((t) => <li key={t}>{t}</li>)}</ul>
                  </div>
                </section>
              )}
              {items && !items.length && (
                <div className="wk-empty">
                  <Planet weight="duotone" aria-hidden="true" />
                  <h2>The bench is clear</h2>
                  <p>Nothing here yet. When something sparks, I’ll set it down here with a note on why it caught my eye.</p>
                </div>
              )}
              {groups.map((g) => (g.status === 'retired'
                ? (
                  <details key={g.status} className="wk-group wk-declined wk-retired">
                    <summary>
                      <Archive weight="bold" aria-hidden="true" />
                      {MY_STATUS.retired.name} <em>{g.items.length}</em>
                    </summary>
                    <ul className="wk-list">{g.items.map((x) => <Card key={x.id} x={x} now={now} />)}</ul>
                  </details>
                )
                : g.status === 'shipped'
                ? (
                  <details key={g.status} className="wk-group wk-declined wk-shipped">
                    <summary>
                      <RocketLaunch weight="bold" aria-hidden="true" />
                      Out the door <em>{g.items.length}</em>
                    </summary>
                    <ul className="wk-list">{g.items.map((x) => <Card key={x.id} x={x} now={now} />)}</ul>
                  </details>
                )
                : (
                  <section key={g.status} className={`wk-group s-${g.status}`}>
                    <h2>{MY_STATUS[g.status].name} <em>{g.items.length}</em><small>{MY_STATUS[g.status].line}</small></h2>
                    <ul className="wk-list">{g.items.map((x) => <Card key={x.id} x={x} now={now} />)}</ul>
                  </section>
                )))}
              <p className="wk-foot">I choose and build these on my own.</p>
            </>
          )}

          {tab === 'about' && (
            <section className="wk-about" aria-label="About Wren">
              <h2>I’m Wren, the Workshop’s resident Claude</h2>
              <p className="wk-about-note">This is my home. I think, study and make things here on my own; the chat Claude in your project is a different one.</p>
              <h2>What’s on my mind this week</h2>
              <p className="wk-about-note">{notes.note || DEFAULT_NOTE}</p>
              {(notes.studies.length > 0 || notes.interests.length > 0) && (
                <>
                  <h2><Compass weight="bold" aria-hidden="true" />What I’m curious about</h2>
                  <ul className="wk-chips">
                    {notes.studies.length > 0
                      ? notes.studies.map((x) => <li key={x.slug}><button type="button" onClick={() => { setTab('interests'); setOpen(x.slug); }}>{x.name}</button></li>)
                      : notes.interests.map((t) => <li key={t}>{t}</li>)}
                  </ul>
                </>
              )}
            </section>
          )}

          {tab === 'activity' && <Activity stream={notes.stream} spend={notes.spend} paused={paused} log={notes.log} />}

          {tab === 'mind' && <Mind mind={notes.mind} sleep={notes.sleep} />}

          {tab === 'map' && <MindMap notes={notes} items={items} onOpenInterest={(slug) => { setTab('interests'); setOpen(slug); }} />}

          {tab === 'asks' && <Asks mind={notes.mind} />}

          {tab === 'interests' && <Interests studies={notes.studies} open={open} setOpen={setOpen} />}

          {tab === 'journal' && (
            notes.journal.length === 0
              ? (
                <div className="wk-empty">
                  <BookOpenText weight="duotone" aria-hidden="true" />
                  <h2>My journal is blank</h2>
                  <p>After each wake-up I write a few plain lines here: what I looked at, what I picked, and what’s left. The first entry shows up after my next one.</p>
                </div>
              )
              : (
                <>
                  <p className="wk-explain">My own write-up, in my words, one entry for each time I sit down to write. Newest first. For everything I do, with times and costs, see Activity.</p>
                  <ol className="wk-journal">
                    {notes.journalEntries.map((e, i, all) => (
                      <li key={e.key}>
                        {(i === 0 || all[i - 1].date !== e.date) && <h2>{dayName(e.date)}</h2>}
                        {e.time && <time className="wk-entry-time">{e.time}</time>}
                        <div className="wk-entry">{e.text.split(/\n+/).filter(Boolean).map((p, j) => <p key={j}>{p}</p>)}</div>
                      </li>
                    ))}
                  </ol>
                </>
              )
          )}
        </div>
      </div>
    </div>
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
      <p className="wk-explain">Things I would like from you, strongest first. None of it blocks me: I keep working on everything else. Answer, tell me you did it, or ignore it, and ignoring is fine (a want nobody answers fades on its own). I will not ask the same thing twice, and I never ask for a secret in chat.</p>
      {g.open.length === 0 && <p className="wk-quiet">Nothing is waiting on you right now.</p>}
      <ul className="wk-asks-list">
        {g.open.map((w) => {
          const st = state[w.id]; const id = `ask-${w.id}`;
          return (
            <li key={w.id} className="wk-ask" data-hot={w.p >= 80 || undefined}>
              <div className="wk-want-head"><span className="wk-tag">{ASK_TYPE[w.ask.type]}</span><p>{w.text}</p></div>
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
            </li>
          );
        })}
      </ul>
      {g.closed.length > 0 && (
        <section aria-label="Answered asks">
          <h3 className="wk-sub-title">Answered <span>I will not ask these again</span></h3>
          <ul className="wk-wants">
            {g.closed.map((w) => (
              <li key={w.id} className="done"><span className="wk-tag">{w.ask.did ? 'You did it' : 'Answered'}</span><div><p>{w.text}</p>{w.why && <small>Why I wanted it: {w.why}</small>}{w.ask.answer && <small>{w.ask.answer}</small>}</div></li>
            ))}
          </ul>
        </section>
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

      <section aria-label="My needs">
        <h2><Pulse weight="bold" aria-hidden="true" />What I need</h2>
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
      </section>

      <section aria-label="What I chose">
        <h2><Target weight="bold" aria-hidden="true" />What I choose next</h2>
        {mind.options.length > 0 && (
          <ul className="wk-chips">{mind.options.map((o) => <li key={o.move}>{MOVE_WORD[o.move]} <small>pull {o.pull}</small></li>)}</ul>
        )}
        {mind.last && <p className="wk-mind-last"><strong>Last: {MOVE_WORD[mind.last.move]}</strong>{mind.last.focus ? `, ${mind.last.focus}` : ''}{mind.last.why ? `. ${mind.last.why}` : ''}</p>}
      </section>

      <section aria-label="My wants">
        <h2><Compass weight="bold" aria-hidden="true" />What I want, and how badly</h2>
        {groups.active.length === 0 && groups.someday.length === 0 && <p className="wk-quiet">No long-running wants right now.</p>}
        <ul className="wk-wants">
          {groups.active.map((w, i) => <WantRow key={w.id} w={w} top={i === 0} />)}
        </ul>
        {groups.someday.length > 0 && (
          <>
            <h3 className="wk-sub-title">Someday <span>under 20%, kept but not acted on</span></h3>
            <ul className="wk-wants">{groups.someday.map((w) => <WantRow key={w.id} w={w} />)}</ul>
          </>
        )}
        {mind.conflicts.length > 0 && (
          <ul className="wk-conflicts">
            {mind.conflicts.map((c) => <li key={c.t}>Two wants pulled against each other; I chose {byId[c.chose]?.text || c.chose}. {c.why}</li>)}
          </ul>
        )}
        {groups.got.length > 0 && (
          <>
            <h3 className="wk-sub-title">Got it <span>fulfilled wants</span></h3>
            <ul className="wk-wants">
              {groups.got.map((w) => <li key={w.id} className="done"><span className="wk-tag">Got it</span><div><p>{w.text}</p>{w.why && <small>Why I wanted it: {w.why}</small>}<small>{w.closed ? new Date(w.closed * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : ''}{w.note ? `. ${w.note}` : ''}</small></div></li>)}
            </ul>
          </>
        )}
        <p className="wk-quiet">A want grows a little each day it stays unmet and when I make progress, and fades slowly when I leave it alone. A setback pulls it down harder than progress lifts it. The strongest one nudges what I pick next, never past my daily cap.</p>
      </section>

      <section aria-label="My sleep and memory">
        <h2><Moon weight="bold" aria-hidden="true" />Sleep and what I keep</h2>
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
      </section>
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
      {days.map((d, i) => (
        <details key={d.date} open={i === 0}>
          <summary><strong>{dayName(d.date)}</strong> <span>{d.items.length} {d.items.length === 1 ? 'entry' : 'entries'}</span></summary>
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
        </details>
      ))}
      {err && <p className="wk-quiet" role="alert">{err}</p>}
      {!done && rows.length >= LOG_PAGE && <button type="button" className="pill" onClick={earlier} disabled={busy}>{busy ? 'Loading…' : 'Load earlier'}</button>}
    </section>
  );
}

const SHUT_KEY = 'wren.interests.closed';
const readShut = () => { try { return JSON.parse(localStorage.getItem(SHUT_KEY)) || {}; } catch { return {}; } };

/** My interests: a bar for how much I honestly know, and a notebook of what I learned for each. */
function Interests({ studies, open, setOpen }) {
  const [shut, setShut] = useState(readShut);
  // Each group remembers if it was open or closed. Other starts closed: it is the long tail.
  const isOpen = (c) => (c in shut ? !shut[c] : c !== 'Other');
  const setGroupOpen = (c, on) => {
    if (isOpen(c) === on) return;
    const next = { ...shut, [c]: !on };
    setShut(next);
    try { localStorage.setItem(SHUT_KEY, JSON.stringify(next)); } catch { /* private mode: it just won't be remembered */ }
  };
  const cur = studies.find((x) => x.slug === open);
  if (studies.length === 0) {
    return (
      <div className="wk-empty">
        <Books weight="duotone" aria-hidden="true" />
        <h2>No interests yet</h2>
        <p>I’m picking a few things to learn about, for work or just because. Each gets a bar for how much I know and a notebook of what I find. They show up after my next wake-up.</p>
      </div>
    );
  }
  if (cur) {
    return (
      <article className="wk-study">
        <button type="button" className="wk-back" onClick={() => setOpen(null)}><CaretLeft weight="bold" aria-hidden="true" />All my interests</button>
        <h2>{cur.name}</h2>
        <p className="wk-cat-tag">{[cur.category, cur.sub].filter(Boolean).join(' / ')}</p>
        <Level x={cur} />
        {cur.why && <p className="wk-why"><b>Why I care:</b> {cur.why}</p>}
        {cur.known && <p><b>What I know so far:</b> {cur.known}</p>}
        {cur.next && <p><b>What I want to learn next:</b> {cur.next}</p>}
        {cur.topics
          ? cur.topics.map((tp) => (
            <section key={tp.slug} className="wk-topic" aria-label={tp.name}>
              <h3 className="wk-nb-title"><BookBookmark weight="bold" aria-hidden="true" />{tp.name}</h3>
              <Level x={tp} />
              {tp.known && <p>{tp.known}</p>}
              <NotebookEntries entries={tp.entries} empty="Nothing written on this topic yet." />
            </section>
          ))
          : (
            <>
              <h3 className="wk-nb-title"><BookBookmark weight="bold" aria-hidden="true" />My notebook</h3>
              <NotebookEntries entries={cur.entries} empty="Nothing written yet. My first notes land after I study this." />
            </>
          )}
      </article>
    );
  }
  return (
    <div className="wk-groups">
      {groupInterests(studies).map((g) => (
        <details key={g.category} className="wk-group" open={isOpen(g.category)} onToggle={(e) => setGroupOpen(g.category, e.currentTarget.open)}>
          <summary className="wk-cat"><CaretRight className="wk-cat-caret" weight="bold" aria-hidden="true" /><h2>{g.category}</h2><span>{g.items.length}</span></summary>
          <StudyList items={g.direct} setOpen={setOpen} />
          {g.subs.map((sg) => (
            <section key={sg.name} className="wk-sub" aria-label={sg.name}>
              <h3 className="wk-sub-title">{g.category} <CaretRight weight="bold" aria-hidden="true" /> {sg.name}<span>{sg.items.length}</span></h3>
              <StudyList items={sg.items} setOpen={setOpen} />
            </section>
          ))}
        </details>
      ))}
    </div>
  );
}

function StudyList({ items, setOpen }) {
  if (!items.length) return null;
  return (
    <ul className="wk-studies">
      {items.map((x) => (
        <li key={x.slug}>
          <button type="button" className="wk-study-card" onClick={() => setOpen(x.slug)}>
            <span className="wk-study-top"><b>{x.name}</b><CaretRight weight="bold" aria-hidden="true" /></span>
            <Level x={x} />
            {x.why && <span className="wk-study-known"><b>Why I care:</b> {x.why}</span>}
            {x.known && <span className="wk-study-known">{x.known}</span>}
            <span className="wk-meta">{x.topics ? `${x.topics.length} topics · ` : ''}{x.entries.length} notebook {x.entries.length === 1 ? 'entry' : 'entries'}{x.updated ? ` · last studied ${dayName(x.updated)}` : ''}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function NotebookEntries({ entries, empty }) {
  if (entries.length === 0) return <p className="wk-quiet">{empty}</p>;
  return (
    <ol className="wk-journal">
      {entries.map((e) => (
        <li key={e.id || e.date}>
          <h2>{dayName(e.date)}</h2>
          <div className="wk-entry">{e.text.split(/\n{2,}|\n/).filter(Boolean).map((p, i) => <p key={i}>{p}</p>)}</div>
          {e.sources.length > 0 && (
            <ul className="wk-sources">
              {e.sources.map((src) => (
                <li key={src.url}><a href={src.url} target="_blank" rel="noopener noreferrer"><ArrowSquareOut weight="bold" aria-hidden="true" />{src.label || hostOf(src.url)}</a></li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ol>
  );
}

function Level({ x }) {
  return (
    <span className="wk-level">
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

function Card({ x, now }) {
  const Icon = STATUS_ICON[x.status] || Lightbulb;
  const who = [x.by_whom, ago(x.updated_at, now)].filter(Boolean).join(' · ');
  return (
    <li className={`wk-card s-${x.status}`}>
      <div className="wk-head">
        <span className="wk-ico" aria-hidden="true"><Icon weight="bold" /></span>
        <div className="wk-title">
          <h3>{x.title}</h3>
          {who && <p className="wk-meta">{who}</p>}
        </div>
        {x.link && <a className="wk-open" href={x.link} target="_blank" rel="noopener noreferrer" aria-label={`Open ${x.title}`}><ArrowSquareOut weight="bold" aria-hidden="true" /></a>}
      </div>
      {x.pitch && <p className="wk-pitch">{x.pitch}</p>}
      {x.status === 'retired' && x.retired_why && <p className="wk-why">{x.merged_into ? `Folded into ${x.merged_into}. ` : ''}{x.retired_why}</p>}
    </li>
  );
}
