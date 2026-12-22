import { useMemo, useState } from 'react';
import { ArrowCounterClockwise, CaretLeft, CaretRight } from '@phosphor-icons/react';
import { dayBuckets, projectTokens, projectDecisions, projectFacts, DAY_MS } from './orbitModel';
import { ago, compact, label, linkFor } from './brainModel';
import { Log } from './Live';
import { SessionCard } from './SessionCard';

/**
 * The panels beside Brain's honeycomb (Honeycomb.jsx): the home panel (what
 * waits on you, what is working now, quiet projects), a project's page, a
 * session's live steps, and the 24 hour replay scrubber.
 */
const STEP_MIN = 10; // scrubber steps, in minutes
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/* The last 24 hours: a bar per half hour, dragged (or arrow-keyed) to replay. */
export function Scrubber({ events, now, atMin, setAtMin }) {
  const buckets = useMemo(() => dayBuckets(events, now), [events, now]);
  const peak = Math.max(1, ...buckets);
  const max = DAY_MS / 60_000;
  const v = max - atMin;
  return (
    <div className="ob-time">
      <span className="ob-when">{atMin ? clock(now - atMin * 60_000) : 'Now'}</span>
      <div className="ob-track">
        <div className="ob-hist" aria-hidden="true">
          {buckets.map((b, i) => <span key={i} className={(i + 1) * 30 <= v ? 'past' : ''} style={{ height: `${10 + (b / peak) * 90}%` }} />)}
        </div>
        <span className="ob-knob" style={{ left: `${(v / max) * 100}%` }} aria-hidden="true" />
        <input type="range" min={0} max={max} step={STEP_MIN} value={v} onChange={(e) => setAtMin(max - Number(e.target.value))}
          aria-label="Replay the last 24 hours" aria-valuetext={atMin ? `${clock(now - atMin * 60_000)}, ${ago(new Date(now - atMin * 60_000).toISOString(), now)} ago` : 'Now'} />
      </div>
      <button type="button" className="ob-golive" onClick={() => setAtMin(0)} disabled={!atMin}>
        {atMin ? <ArrowCounterClockwise size={16} weight="bold" aria-hidden="true" /> : null}Live
      </button>
    </div>
  );
}

const covers = (item) => item.nodes ?? [item.node];

/* One ask that waits on the person: open it, park it, or mark it done. */
function Ask({ item, nodes, now, onDone, onHold, count, onPrev, onNext, index }) {
  const [err, setErr] = useState(null);
  const [going, setGoing] = useState(false);
  const href = linkFor(item.node, nodes);
  const act = async (fn) => {
    setErr(null); setGoing(true);
    try { await fn(); } catch (e) { setErr(String(e.message || e)); setGoing(false); }
  };
  return (
    <div className={`ob-ask${going ? ' is-going' : ''}`}>
      {count > 0 && <span className="ob-pill is-need">{count} need{count > 1 ? '' : 's'} you</span>}
      <h3>{item.line || 'Waiting on you'}</h3>
      <p className="ob-meta">{item.planet ? label(item.planet) : 'Other work'} · {item.node.title} · {ago(item.at, now)} ago{item.stale ? ' · still open' : ''}</p>
      {err && <p className="ob-err" role="alert">{err}</p>}
      <div className="ob-acts">
        {href && <a className="hs-btn" href={href} target="_blank" rel="noreferrer">{item.node.kind === 'chat' ? 'Open the chat' : 'Open the thread'}</a>}
        <button type="button" className="hs-btn quiet" onClick={() => act(() => onHold(covers(item), true))}>Later</button>
        <button type="button" className="hs-btn quiet" onClick={() => act(() => onDone(covers(item)))}>Done</button>
      </div>
      {onNext && (
        <div className="ob-decknav">
          <button type="button" onClick={onPrev} aria-label="Previous ask"><CaretLeft size={16} weight="bold" aria-hidden="true" />Prev</button>
          <span>{index + 1} of {count}</span>
          <button type="button" onClick={onNext} aria-label="Next ask">Next<CaretRight size={16} weight="bold" aria-hidden="true" /></button>
        </div>
      )}
    </div>
  );
}

export function HomePanel({ world, waiting, deck, setDeck, atMin, at, now, nodes, lineOf, onSession, onProject, onDone, onHold, onHot }) {
  const i = Math.min(deck, Math.max(0, waiting.length - 1));
  const lanes = world.flatMap((p) => p.sessions.filter((s) => s.state === 'working' || s.state === 'waiting').map((s) => ({ s, p })));
  const quiet = world.filter((p) => !p.working && !p.needs.length);
  return (
    <div className="ob-home">
      {atMin > 0 && <p className="ob-pill is-done">Replaying {clock(at)}</p>}
      {!atMin && (
        <>
          <h2 className="ob-sec">Waiting on you</h2>
          {waiting.length
            ? <Ask key={waiting[i].node.id} item={waiting[i]} nodes={nodes} now={now} onDone={onDone} onHold={onHold} count={waiting.length} index={i}
              onPrev={waiting.length > 1 ? () => setDeck((i - 1 + waiting.length) % waiting.length) : null}
              onNext={waiting.length > 1 ? () => setDeck((i + 1) % waiting.length) : null} />
            : <p className="ob-empty">Nothing is waiting on you. A project glows coral when one of its sessions hands you the next step.</p>}
        </>
      )}
      <h2 className="ob-sec">{atMin ? 'Working then' : 'Working now'} <span>({lanes.length})</span></h2>
      {lanes.length ? (
        <ul className="ob-lanes">
          {lanes.map(({ s, p }) => {
            const line = lineOf(s);
            return (
              <li key={s.id}>
                <button type="button" className="ob-lane" onClick={() => onSession(s.id)} onPointerEnter={() => onHot(s.id)} onPointerLeave={() => onHot(null)} onFocus={() => onHot(s.id)} onBlur={() => onHot(null)}>
                  <span className="ob-dot" style={{ background: p.color }} aria-hidden="true" />
                  <b>{s.title}</b>
                  <span className={`ob-pill ${s.state === 'waiting' ? 'is-need' : 'is-live'}`}>{s.state === 'waiting' ? 'needs you' : 'live'}</span>
                  <span className="ob-step">{line?.text ?? 'Working…'}</span>
                  <small>{p.name}{line ? ` · ${ago(line.when, now)}` : ''}</small>
                </button>
              </li>
            );
          })}
        </ul>
      ) : <p className="ob-empty">{atMin ? 'Nothing was running at that moment.' : 'No session is running. When one starts, it shows here a second later.'}</p>}
      {quiet.length > 0 && (
        <>
          <h2 className="ob-sec">Quiet projects</h2>
          <div className="ob-chips">{quiet.slice(0, 16).map((p) => <button type="button" key={p.id} onClick={() => onProject(p.id)}><span className="ob-dot" style={{ background: p.color }} aria-hidden="true" />{p.name}</button>)}</div>
        </>
      )}
    </div>
  );
}

const TABS = [{ key: 'overview', label: 'Overview' }, { key: 'sessions', label: 'Sessions' }, { key: 'decisions', label: 'Decisions' }, { key: 'knows', label: 'Knows' }];

export function ProjectPanel({ p, data, now, tab, setTab, onBack, onSession, onDone, onHold }) {
  const tokens = useMemo(() => projectTokens(p, data.events, now), [p, data.events, now]);
  const decisions = useMemo(() => projectDecisions(p, data.events), [p, data.events]);
  const facts = useMemo(() => projectFacts(p, data.knowledge ?? []), [p, data.knowledge]);
  const peak = Math.max(1, ...tokens.map((t) => t.tokens));
  const rows = p.sessions.map((s) => (
    <li key={s.id}>
      <button type="button" className="ob-row" onClick={() => onSession(s.id)}>
        <span className={`ob-pill ${s.state === 'working' ? 'is-live' : s.state === 'waiting' ? 'is-need' : 'is-done'}`}>{s.state === 'working' ? 'Live' : s.state === 'waiting' ? 'Needs you' : 'Done'}</span>
        <span className="grow">{s.title}</span>
        <small>{ago(s.last?.at ?? s.node.last_seen_at, now)}</small>
      </button>
    </li>
  ));
  return (
    <div className="ob-project">
      <button type="button" className="ob-back" onClick={onBack}><CaretLeft size={16} weight="bold" aria-hidden="true" />All projects</button>
      <h2 className="ob-title">{p.name}</h2>
      <p className="ob-meta">{p.sessions.length + p.more} sessions today{p.working ? ` · ${p.working} working` : ''}{p.needs.length ? ` · ${p.needs.length} need you` : ''}</p>
      <div className="hs-tabs ob-tabs" role="tablist" aria-label="Project sections">
        {TABS.map((t) => <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={tab === t.key ? 'on' : ''} onClick={() => setTab(t.key)}>{t.label}</button>)}
      </div>
      {tab === 'overview' && (
        <>
          {p.needs.map((item) => <div className="ob-box" key={item.node.id}><Ask item={item} nodes={data.nodes} now={now} onDone={onDone} onHold={onHold} count={0} /></div>)}
          <div className="ob-box"><h3>Sessions ({p.sessions.length + p.more})</h3>{rows.length ? <ul className="ob-rows">{rows}</ul> : <p className="ob-empty">Nothing ran here in the last day.</p>}</div>
          <div className="ob-box">
            <h3>Tokens per day</h3>
            <div className="ob-tok" role="img" aria-label={`Tokens per day, last 7 days: ${tokens.map((t) => compact(t.tokens)).join(', ')}`}>
              {tokens.map((t) => <div key={t.day.toISOString()}><span style={{ height: `${Math.max(3, (t.tokens / peak) * 64)}px` }} title={`${compact(t.tokens)} tokens`} /><small>{t.day.toLocaleDateString(undefined, { weekday: 'short' })}</small></div>)}
            </div>
          </div>
          {decisions[0] && <div className="ob-box"><h3>Latest decision</h3><p>{decisions[0].summary}</p></div>}
        </>
      )}
      {tab === 'sessions' && (rows.length ? <ul className="ob-rows ob-box">{rows}</ul> : <p className="ob-empty">Nothing ran here in the last day.</p>)}
      {tab === 'decisions' && (decisions.length
        ? <ul className="ob-rows ob-box">{decisions.map((d) => <li key={d.id} className="ob-row"><span className="grow">{d.summary}</span><small>{ago(d.at, now)}</small></li>)}</ul>
        : <p className="ob-empty">No decisions recorded for this project in the last two weeks.</p>)}
      {tab === 'knows' && (facts.length
        ? facts.map((f) => <div key={f.id} className="ob-box"><h3>{f.title}</h3><p className="ob-fact">{String(f.body).slice(0, 600)}</p>{f.status === 'disputed' && <span className="ob-pill is-need">disputed</span>}</div>)
        : <p className="ob-empty">The brain has no facts filed under {p.name} yet. Everything it knows is under Knows.</p>)}
    </div>
  );
}

export function SessionPanel({ hit, live, stream, data, me, now, onBack, onPick }) {
  const { s, p } = hit;
  if (live) {
    return (
      <div className="ob-session">
        <button type="button" className="ob-back" onClick={onBack}><CaretLeft size={16} weight="bold" aria-hidden="true" />{p.name}</button>
        <Log key={live.id} session={live} rows={stream.rows} stream={stream} now={now} pane="log" onBack={onBack} />
      </div>
    );
  }
  return (
    <div className="ob-session ob-card">
      <SessionCard node={s.node} planet={p.node} nodes={data.nodes} events={data.events} subs={s.subs} me={me} now={now} onPick={onPick} onBack={onBack} />
    </div>
  );
}
