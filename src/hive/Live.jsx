import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useStream } from './brainData';
import { liveSessions, streamOf, lastStep, withGaps, span } from './liveModel';
import { ago } from './brainModel';
import {
  ArrowDown, Brain as BrainIcon, CaretLeft, ChatText, FileText, Globe, MagnifyingGlass, PencilSimple, PlugsConnected, Terminal, TreeStructure, User, Wrench,
} from '@phosphor-icons/react';

/**
 * Brain's Live view: every one of the person's Claude sessions, running ones
 * first, and for the one picked a log of what it is doing step by step as it
 * happens: its tool calls, what it says between them and its reasoning. Only
 * the person's own sessions stream, and only they can read the stream.
 */

const FILTERS = [
  { id: 'all', name: 'Everything' },
  { id: 'tool', name: 'Actions' },
  { id: 'words', name: 'Words' },
];
const keep = { all: () => true, tool: (r) => r.kind === 'tool' || r.kind === 'prompt', words: (r) => r.kind !== 'tool' };

const TOOL_ICON = {
  Bash: Terminal, Read: FileText, Write: PencilSimple, Edit: PencilSimple, MultiEdit: PencilSimple, NotebookEdit: PencilSimple,
  Grep: MagnifyingGlass, Glob: MagnifyingGlass, WebSearch: MagnifyingGlass, WebFetch: Globe, Agent: TreeStructure, Task: TreeStructure,
};
function StepIcon({ row }) {
  const I = row.kind === 'prompt' ? User : row.kind === 'thought' ? BrainIcon : row.kind === 'text' ? ChatText
    : TOOL_ICON[row.tool] ?? (String(row.tool).startsWith('mcp__') ? PlugsConnected : Wrench);
  return <I weight="bold" aria-hidden="true" />;
}

const clock = (at) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
const KIND_NAME = { prompt: 'You asked', thought: 'Thinking', text: 'Said', tool: 'Did' };

export function Live({ data, me, now, useSteps = useStream }) {
  const sessions = useMemo(() => liveSessions(data.nodes, data.events, me, now), [data.nodes, data.events, me, now]);
  const allIds = useMemo(() => sessions.flatMap((s) => s.ids), [sessions]);
  const stream = useSteps(allIds, me, sessions.length > 0, 600);
  const [pickedId, setPickedId] = useState(null);
  const [pane, setPane] = useState('list'); // phone: which half shows
  const picked = sessions.find((s) => s.id === pickedId) ?? sessions.find((s) => s.running) ?? sessions[0] ?? null;

  if (!me) return <div className="brain-empty"><h2>Sign in to watch your sessions</h2></div>;
  if (!sessions.length) {
    return (
      <div className="brain-empty">
        <h2>No sessions running</h2>
        <p>When one of your Claude threads starts working, its steps appear here a second after they happen.</p>
      </div>
    );
  }
  return (
    <div className="live" data-pane={pane}>
      <ul className="live-list" aria-label="Your sessions">
        {sessions.map((s) => {
          const step = lastStep(stream.rows, s.ids);
          const on = picked?.id === s.id;
          return (
            <li key={s.id}>
              <button type="button" className={`live-item ${on ? 'is-on' : ''}`} aria-current={on ? 'true' : undefined} onClick={() => { setPickedId(s.id); setPane('log'); }}>
                <span className={`dot st-${s.running ? (s.quiet ? 'idle' : 'working') : s.status}${s.running && !s.quiet ? ' is-pulsing' : ''}`} aria-hidden="true" />
                <span className="live-item-main">
                  <span className="live-item-title">{s.title}</span>
                  <span className="live-item-step">{step ? step.body : s.running ? 'Working…' : s.status === 'waiting' ? 'Waiting on you' : 'Idle'}</span>
                </span>
                <span className="live-item-meta">{s.planet ? <span>{s.planet}</span> : null}<span>{ago(step?.at ?? s.at, now)}</span></span>
              </button>
            </li>
          );
        })}
      </ul>
      {picked && <Log key={picked.id} session={picked} rows={stream.rows} stream={stream} now={now} pane={pane} onBack={() => setPane('list')} />}
    </div>
  );
}

export function Log({ session, rows, stream, now, pane, onBack }) {
  const [filter, setFilter] = useState('all');
  const mine = useMemo(() => streamOf(rows, session.ids), [rows, session.ids]);
  const shown = useMemo(() => withGaps(mine.filter(keep[filter])), [mine, filter]);
  const box = useRef(null);
  const [stick, setStick] = useState(true);
  const newest = mine.at(-1);
  const idle = newest ? Math.max(0, Math.round((now - Date.parse(newest.at)) / 1000)) : null;

  const onScroll = () => {
    const el = box.current;
    if (el) setStick(el.scrollHeight - el.scrollTop - el.clientHeight < 48);
  };
  useLayoutEffect(() => {
    const el = box.current;
    if (el && stick) el.scrollTop = el.scrollHeight;
  }, [shown.length, stick, pane]); // pane: on a phone the log is hidden until picked, and has no height till then
  useEffect(() => { setStick(true); }, [session.id]);
  const jump = () => { const el = box.current; if (el) { el.scrollTop = el.scrollHeight; setStick(true); } };

  const state = !session.running ? (session.status === 'waiting' ? 'Waiting on you' : session.status === 'done' ? 'Finished' : 'Idle')
    : idle !== null && idle < 45 ? 'Working now' : idle !== null ? `Quiet for ${span(idle)}` : 'Working';

  return (
    <section className="live-log" aria-label={`Steps of ${session.title}`}>
      <header className="live-head">
        <button type="button" className="side-back live-back" onClick={onBack}><CaretLeft weight="bold" aria-hidden="true" />Sessions</button>
        <h2>{session.title}</h2>
        <p className="muted">
          <span className={`dot st-${session.running ? (session.quiet ? 'idle' : 'working') : session.status}`} aria-hidden="true" /> {state}
          {session.planet ? ` · ${session.planet}` : ''}
          {session.url ? <> · <a href={session.url} target="_blank" rel="noreferrer">Open the thread</a></> : null}
        </p>
        <div className="live-filter" role="group" aria-label="Show">
          {FILTERS.map((f) => <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.name}</button>)}
        </div>
      </header>
      <div className="live-scroll" ref={box} onScroll={onScroll} tabIndex={0} role="log" aria-live="off">
        {stream.hasOlder && <button type="button" className="btn quiet live-older" onClick={stream.older}>Load earlier steps</button>}
        {stream.loading && !shown.length && <p className="muted live-note">Loading steps…</p>}
        {!stream.loading && !shown.length && (
          <p className="muted live-note">
            {mine.length ? 'Nothing of this kind yet.' : 'No steps yet. A session streams once its environment has the latest Muster hook, which updates itself at the start of the next session.'}
          </p>
        )}
        <ol className="live-steps">
          {shown.map((r) => (
            <li key={r.id} className={`step step-${r.kind}`}>
              {r.gap ? <span className="step-gap">{span(r.gap)} pause</span> : null}
              <span className="step-icon"><StepIcon row={r} /></span>
              <span className="step-body"><span className="step-kind">{KIND_NAME[r.kind]}</span> <span className="step-text">{r.body}</span></span>
              <time className="step-time" dateTime={r.at}>{clock(r.at)}</time>
            </li>
          ))}
        </ol>
      </div>
      {!stick && shown.length > 0 && <button type="button" className="live-jump btn" onClick={jump}><ArrowDown weight="bold" aria-hidden="true" /> Latest</button>}
    </section>
  );
}
