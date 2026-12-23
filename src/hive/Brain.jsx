import { useEffect, useMemo, useState } from 'react';
import '@/styles/brain.css';
import '@/styles/orbit.css';
import { useBrain, useMessages, useStream, searchBrain, disputeFact } from './brainData';
import { needsYou, heldAsks, workKey, linkFor, usage, knowledgeBy, label, ago, compact, messageList, readableTitles } from './brainModel';
import { liveSessions } from './liveModel';
import { orbitWorld } from './orbitModel';
import { Live, Log } from './Live';
import { Honeycomb } from './Honeycomb';
import { SessionCard } from './SessionCard';
import { AppShell, DetailSheet, Module, Row, useListView, wantsAssistant } from './shell';
import { CaretDown, CaretRight } from '@phosphor-icons/react';

/**
 * Hive Brain: every Claude session, agent and fact your household's work
 * reports. Opens on the honeycomb (Honeycomb.jsx: a cluster of glass cells per
 * project, a cell per session showing what it is doing right now, what needs
 * you glowing), with Live (your own sessions, step by
 * step), Needs you (with On hold and Messages), Usage and Knows one tap away.
 * Reads as the signed-in person, so each person sees their own work and their
 * household's, never anyone's private work. Hive TV draws the same data its
 * own way (TV.jsx) and is not changed by this view.
 */
const VIEWS = [
  { id: 'comb', name: 'Honeycomb' },
  { id: 'live', name: 'Live' },
  { id: 'needs', name: 'Needs you' },
  { id: 'usage', name: 'Usage' },
  { id: 'brain', name: 'Knows' },
];
const FILTERS = [{ id: 'all', name: 'Everything' }, { id: 'live', name: 'Working now' }, { id: 'need', name: 'Needs you' }];
const OLD_VIEW = { solar: 'comb', orbit: 'comb' }; // a remembered view from before the honeycomb

export function Brain({ onHome, signedIn, me }) {
  const [view, setView] = useState(() => { try { const v = localStorage.getItem('hive.brain.view') || 'comb'; return OLD_VIEW[v] ?? (VIEWS.some((x) => x.id === v) ? v : 'comb'); } catch { return 'comb'; } });
  const list = useListView('brain');
  const brain = useBrain(signedIn);
  const { error, loading, reload, live } = brain;
  // Titles a person can read, even for work reported before the reporter learned to name it.
  const data = useMemo(() => (brain.data ? { ...brain.data, nodes: readableTitles(brain.data.nodes, brain.data.events) } : null), [brain.data]);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const pick = (id) => { setView(id); try { localStorage.setItem('hive.brain.view', id); } catch { /* private mode */ } };
  const waiting = useMemo(() => (data ? needsYou(data.nodes, data.events, me) : []), [data, me]);
  const held = useMemo(() => (data ? heldAsks(data.nodes, data.events, me) : []), [data, me]);
  const msgs = useMessages(signedIn);
  const letters = useMemo(() => messageList(msgs.messages, me, msgs.mates), [msgs.messages, me, msgs.mates]);
  const unread = letters.filter((m) => m.unread).length;
  // The person's own sessions stream their steps (owner only): the honeycomb's cells read them.
  const lives = useMemo(() => (data && me ? liveSessions(data.nodes, data.events, me, now) : []), [data, me, now]);
  const stream = useStream(useMemo(() => lives.flatMap((s) => s.ids), [lives]), me, view === 'comb' && lives.length > 0, 600);
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const onAsk = (text) => { if (wantsAssistant(text)) return false; setQuery(text); pick('brain'); }; // a question opens Ask Hive; plain words filter the brain
  const onComb = view === 'comb' && !list.on;

  return (
    <AppShell app="brain" onHome={onHome} tone="ink" className={`brain${onComb ? ' ob-dark' : ''}`}
      list={view === 'comb' ? { ...list, objectLabel: 'Honeycomb' } : undefined}
      ask={{ placeholder: 'Ask what the brain knows', onAsk, assist: true }}>
      <div className="ob-views">
        <nav className="ob-tabs-row" role="tablist" aria-label="Brain sections">
          {VIEWS.map((v) => (
            <button key={v.id} type="button" role="tab" aria-selected={view === v.id} onClick={() => pick(v.id)}>
              {v.name}{v.id === 'needs' && waiting.length + unread ? <span className="brain-count">{waiting.length + unread}</span> : null}
            </button>
          ))}
        </nav>
        {onComb && data && (
          <div className="ob-filter" role="group" aria-label="Show on the honeycomb">
            {FILTERS.map((f) => <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.name}</button>)}
          </div>
        )}
        {signedIn && data && <span className={`brain-live ${live ? 'is-on' : ''}`} title={live ? 'Updating live' : 'Reconnecting; catching up every 30 seconds'}>{live ? 'Live' : 'Catching up'}</span>}
      </div>
      <div className={`brain-body${onComb ? ' is-orbit' : ''}`}>
        {!signedIn && <Empty title="Sign in to see the brain">It shows your household&apos;s work, so it needs your Hive account.</Empty>}
        {signedIn && loading && <Empty title="Loading the brain…" />}
        {signedIn && error && <Empty title="The brain could not load">{String(error.message || error)} <button type="button" className="hs-btn" onClick={reload}>Try again</button></Empty>}
        {data && view === 'comb' && !list.on && <Honeycomb data={data} me={me} now={now} waiting={waiting} held={held} onDone={brain.markDone} onHold={brain.markHeld} lives={lives} stream={stream} filter={filter} />}
        {data && view === 'comb' && list.on && <ProjectList data={data} me={me} now={now} waiting={waiting} lives={lives} />}
        {data && view === 'live' && <Live data={data} me={me} now={now} />}
        {data && view === 'needs' && <NeedsYou items={waiting} held={held} now={now} msgs={msgs} letters={letters} nodes={data.nodes} onDone={brain.markDone} onHold={brain.markHeld} />}
        {data && view === 'usage' && <Usage data={data} now={now} />}
        {data && view === 'brain' && <Knowledge rows={data.knowledge} onChanged={reload} query={query} />}
      </div>
    </AppShell>
  );
}

function Empty({ title, children }) {
  return <div className="brain-empty"><h2>{title}</h2>{children ? <p>{children}</p> : null}</div>;
}

/* The honeycomb as a plain list: every project with its sessions; a session opens in the detail sheet. */
function ProjectList({ data, me, now, waiting, lives }) {
  const world = useMemo(() => orbitWorld(data.nodes, data.events, { now, needs: waiting, edges: data.edges }), [data, now, waiting]);
  const stream = useStream(useMemo(() => lives.flatMap((s) => s.ids), [lives]), me, lives.length > 0, 600);
  const [open, setOpen] = useState(null);
  const liveOf = new Map(lives.flatMap((l) => l.ids.map((id) => [id, l])));
  const hit = open && world.flatMap((p) => p.sessions.map((s) => ({ s, p }))).find((x) => x.s.id === open);
  const STATE = { working: 'Working', waiting: 'Needs you', done: 'Done' };
  return (
    <div className="ob-list">
      {world.map((p) => (
        <Module key={p.id} title={`${p.name}${p.needs.length ? ` · ${p.needs.length} need you` : p.working ? ` · ${p.working} working` : ''}`}>
          {p.sessions.length
            ? p.sessions.map((s) => <Row key={s.id} lead={<span className="ob-dot" style={{ background: p.color }} />} title={s.title} detail={STATE[s.state]} trail={ago(s.last?.at ?? s.node.last_seen_at, now)} onClick={() => setOpen(s.id)} />)
            : <Row title="Quiet" detail="No sessions in the last day" />}
        </Module>
      ))}
      {hit && (
        <DetailSheet app="brain" title={hit.s.title} status={`${hit.p.name} · ${STATE[hit.s.state]}`} onClose={() => setOpen(null)}>
          {liveOf.get(hit.s.id)
            ? <div className="ob-sheet-log"><Log session={liveOf.get(hit.s.id)} rows={stream.rows} stream={stream} now={now} pane="log" onBack={() => setOpen(null)} /></div>
            : <SessionCard node={hit.s.node} planet={hit.p.node} nodes={data.nodes} events={data.events} subs={hit.s.subs} me={me} now={now} onPick={setOpen} onBack={() => setOpen(null)} />}
        </DetailSheet>
      )}
    </div>
  );
}

/* ---------- Needs you ---------- */

function NeedsYou({ items, held, now, msgs, letters, nodes, onDone, onHold }) {
  const [err, setErr] = useState(null);
  const [showHeld, setShowHeld] = useState(false);
  const showMessages = msgs.ready && (msgs.mates.length > 0 || letters.length > 0);
  // The same list the tab counts: Done or Hold takes an item out of both at once.
  const open = items;
  const act = async (fn) => {
    setErr(null);
    try { await fn(); } catch (e) { setErr(String(e.message || e)); }
  };
  const covers = (item) => item.nodes ?? [item.node];
  // Bringing one back takes the hold off every node of that work that carries one.
  const heldNodes = (item) => {
    const keys = new Set(covers(item).map(workKey));
    return nodes.filter((n) => keys.has(workKey(n)) && n.attrs?.held_at);
  };
  if (!open.length && !held.length && !showMessages) return <Empty title="Nothing is waiting on you">When a session or chat that is still going hands you the next step (a YOU: line), it shows up here until you answer it or mark it done. Nothing drops off by itself.</Empty>;
  const card = (item, onHoldList) => {
    const { node, line, at, stale, planet } = item;
    const href = linkFor(node, nodes);
    const more = covers(item).length - 1;
    const cls = onHoldList ? 'brain-card is-held' : stale ? 'brain-card is-stale' : 'brain-card';
    return (
      <li key={node.id} className={cls}>
        <p className="card-where">
          {planet ? label(planet) : 'Other work'} · {onHoldList ? `on hold for ${ago(item.heldAt, now)}` : `${ago(at, now)} ago`}
          {!onHoldList && stale && <span className="tag">still open</span>}
        </p>
        <h3>{line || 'Waiting on you'}</h3>
        <p className="muted">{node.title}{more > 0 && ` · also asked in ${covers(item).slice(1).map((n) => n.title).join(', ')}`}</p>
        <div className="card-acts">
          {href && <a className="btn" href={href} target="_blank" rel="noreferrer">{node.kind === 'chat' ? 'Open the chat' : 'Open the thread'}</a>}
          {onHoldList
            ? <button type="button" className="btn quiet" onClick={() => act(() => onHold(heldNodes(item), false))}>Bring back</button>
            : <button type="button" className="btn quiet" onClick={() => act(() => onHold(covers(item), true))}>Put on hold</button>}
          <button type="button" className="btn quiet" onClick={() => act(() => onDone(covers(item)))}>Done</button>
        </div>
      </li>
    );
  };
  return (
    <div className="needs">
      {showMessages && <Messages msgs={msgs} letters={letters} now={now} />}
      {open.length > 0 && <h2 className="needs-head">Waiting on you <span className="brain-count">{open.length}</span></h2>}
      {err && <p className="needs-err" role="alert">{err}</p>}
      {open.length ? <ul className="brain-cards">{open.map((item) => card(item, false))}</ul> : <p className="muted needs-none">No session is waiting on you.</p>}
      {held.length > 0 && (
        <section className="needs-held" aria-label="On hold">
          <button type="button" className="needs-held-toggle" aria-expanded={showHeld} onClick={() => setShowHeld((v) => !v)}>
            {showHeld ? <CaretDown weight="bold" aria-hidden="true" /> : <CaretRight weight="bold" aria-hidden="true" />}
            On hold <span className="brain-count quiet">{held.length}</span>
          </button>
          {showHeld && (
            <>
              <p className="muted">Parked until you bring them back. Hive asks about each one once a week.</p>
              <ul className="brain-cards">{held.map((item) => card(item, true))}</ul>
            </>
          )}
        </section>
      )}
    </div>
  );
}

/* Messages between household members' Claudes: new ones first, a reply box on each. */
function Messages({ msgs, letters, now }) {
  const [to, setTo] = useState('');
  const [draft, setDraft] = useState('');
  const [replying, setReplying] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const recipient = to || msgs.mates[0]?.user_id || '';

  const send = async (who, body, replyTo, done) => {
    if (!body.trim()) return;
    setBusy(true); setErr(null);
    try {
      await msgs.send(replyTo ? null : who, body.trim(), replyTo);
      if (replyTo) await msgs.markRead([replyTo]).catch(() => {});
      done();
    } catch (e) { setErr(e.message || String(e)); } finally { setBusy(false); }
  };

  return (
    <section className="messages" aria-label="Messages">
      <h2>Messages</h2>
      <p className="muted">Notes between your household&apos;s Claudes. Theirs reads yours at the start of its next conversation.</p>
      {msgs.mates.length > 0 && (
        <form className="compose" onSubmit={(e) => { e.preventDefault(); send(recipient, draft, null, () => setDraft('')); }}>
          {msgs.mates.length > 1 ? (
            <select value={recipient} onChange={(e) => setTo(e.target.value)} aria-label="To">
              {msgs.mates.map((m) => <option key={m.user_id} value={m.user_id}>{m.name}</option>)}
            </select>
          ) : <span className="compose-to">To {msgs.mates[0].name}</span>}
          <textarea value={draft} onChange={(e) => setDraft(e.target.value)} rows={2} maxLength={4000} placeholder="Tell their Claude something" />
          <button type="submit" disabled={busy || !draft.trim()}>Send</button>
        </form>
      )}
      {err && <p className="msg-err" role="alert">{err}</p>}
      <ul className="msg-list">
        {letters.slice(0, 30).map((m) => (
          <li key={m.id} className={`msg${m.unread ? ' unread' : ''}${m.mine ? ' mine' : ''}`}>
            <p className="card-where">
              {m.mine ? `To ${m.toName}` : `From ${m.fromName}`} · {ago(m.created_at, now) === 'now' ? 'just now' : `${ago(m.created_at, now)} ago`}
              {m.reply_to ? ' · reply' : ''}
              {m.mine && (m.read_at ? ' · read' : ' · not read yet')}
            </p>
            <p className="msg-body">{m.body}</p>
            {!m.mine && (
              <div className="msg-actions">
                {m.unread && <button type="button" onClick={() => msgs.markRead([m.id]).catch((e) => setErr(e.message))}>Got it</button>}
                <button type="button" onClick={() => setReplying(replying?.id === m.id ? null : { id: m.id, text: '' })}>Reply</button>
              </div>
            )}
            {replying?.id === m.id && (
              <form className="compose" onSubmit={(e) => { e.preventDefault(); send(null, replying.text, m.id, () => setReplying(null)); }}>
                <textarea autoFocus value={replying.text} onChange={(e) => setReplying({ id: m.id, text: e.target.value })} rows={2} maxLength={4000} placeholder={`Reply to ${m.fromName}`} />
                <button type="submit" disabled={busy || !replying.text.trim()}>Send</button>
              </form>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ---------- Usage ---------- */

function Usage({ data, now }) {
  const u = useMemo(() => usage(data.events, data.nodes, now, 14), [data, now]);
  const peak = Math.max(1, ...u.days.map((d) => d.tokens));
  const top = Math.max(1, ...u.planets.map((p) => p.tokens));
  return (
    <div className="usage">
      <div className="usage-tiles">
        <div className="tile"><b>{compact(u.total.tokens)}</b><span>tokens, 14 days</span></div>
        <div className="tile"><b>{u.total.sessions}</b><span>sessions</span></div>
        <div className="tile"><b>{u.total.cost ? `$${u.total.cost.toFixed(2)}` : '—'}</b><span>cost reported</span></div>
      </div>
      <h2>Tokens per day</h2>
      <div className="usage-days" role="img" aria-label="Tokens per day for the last 14 days">
        {u.days.map((d) => (
          <div key={d.day} className="day" title={`${d.day}: ${compact(d.tokens)} tokens, ${d.sessions} sessions`}>
            <div className="bar" style={{ height: `${(d.tokens / peak) * 100}%` }} />
            <span>{new Date(`${d.day}T12:00:00Z`).toLocaleDateString(undefined, { weekday: 'narrow' })}</span>
          </div>
        ))}
      </div>
      <h2>By project</h2>
      <ul className="usage-planets">
        {u.planets.map((p) => (
          <li key={p.node.id}>
            <span className="name">{label(p.node)}</span>
            <span className="track"><span className="fill" style={{ width: `${(p.tokens / top) * 100}%` }} /></span>
            <span className="muted">{compact(p.tokens)} · {p.sessions} sessions</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------- Brain (knowledge) ---------- */

function Knowledge({ rows, onChanged, query = '' }) {
  const [q, setQ] = useState(query);
  useEffect(() => { if (query) setQ(query); }, [query]);
  const [hits, setHits] = useState(null);
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);
  const groups = useMemo(() => knowledgeBy(rows), [rows]);

  useEffect(() => {
    if (q.trim().length < 2) { setHits(null); return undefined; }
    const id = setTimeout(() => { searchBrain(q.trim()).then(setHits).catch((e) => setErr(e.message)); }, 250);
    return () => clearTimeout(id);
  }, [q]);

  const dispute = async (id) => {
    setBusy(id); setErr(null);
    try { await disputeFact(id); onChanged(); } catch (e) { setErr(e.message); } finally { setBusy(null); }
  };

  return (
    <div className="knowledge">
      <input type="search" className="brain-search" placeholder="Search what the brain knows" value={q} onChange={(e) => setQ(e.target.value)} />
      {err && <p className="brain-error">{err}</p>}
      {hits && (
        <ul className="brain-cards">
          {!hits.length && <li className="muted">Nothing matches.</li>}
          {hits.map((k) => <Fact key={k.id} k={k} onDispute={dispute} busy={busy === k.id} />)}
        </ul>
      )}
      {!hits && !groups.length && <Empty title="The brain knows nothing yet">Facts arrive when sessions record them with <code>muster report --subject …</code>, and from the backfill.</Empty>}
      {!hits && groups.map((g) => (
        <section key={g.name}>
          <h2>{g.name}</h2>
          <ul className="brain-cards">
            {g.items.map((item) => item.now.map((k) => <Fact key={k.id} k={k} history={item.history} onDispute={dispute} busy={busy === k.id} />))}
          </ul>
        </section>
      ))}
    </div>
  );
}

const LONG = 600;

function Fact({ k, history = [], onDispute, busy }) {
  const [open, setOpen] = useState(false);
  const long = k.body.length > LONG;
  return (
    <li className={`brain-card fact is-${k.status}`}>
      <h3>{k.title}{k.status === 'disputed' && <span className="tag">disputed</span>}{k.stale && <span className="tag">not checked in 30 days</span>}</h3>
      <p className="fact-body">{long && !open ? `${k.body.slice(0, LONG).trimEnd()}…` : k.body}</p>
      {long && <button type="button" className="fact-more" onClick={() => setOpen(!open)}>{open ? 'Show less' : 'Show all'}</button>}
      <p className="card-where">
        {k.subject && <code>{k.subject}</code>}
        {k.source_url && <a href={k.source_url} target="_blank" rel="noopener noreferrer">source</a>}
        {k.status === 'current' && <button type="button" onClick={() => onDispute(k.id)} disabled={busy}>{busy ? 'Marking…' : 'This is wrong'}</button>}
      </p>
      {history.length > 0 && (
        <details>
          <summary>Replaced {history.length} earlier {history.length === 1 ? 'version' : 'versions'}</summary>
          <ul>{history.map((h) => <li key={h.id}><s>{h.body.slice(0, 300)}</s></li>)}</ul>
        </details>
      )}
    </li>
  );
}
