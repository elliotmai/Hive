import { useEffect, useMemo, useRef, useState } from 'react';
import '@/styles/brain.css';
import { useBrain, useMessages, searchBrain, disputeFact } from './brainData';
import { headline } from './brainHeadline';
import { needsYou, heldAsks, workKey, readableTitles, linkFor, usage, knowledgeBy, label, ago, compact, eventsFor, messageList, system } from './brainModel';
import { SolarCanvas } from './SolarCanvas';
import { Live } from './Live';
import { planets, fireFor } from './tvModel';
import { CaretDown, CaretLeft, CaretRight } from '@phosphor-icons/react';

/**
 * Hive Brain: every Claude session, agent and fact your household's work
 * reports, in five views (Live: your own sessions, step by step). Reads as the signed-in person, so each person sees
 * their own work and their household's, never anyone's private work.
 */
const VIEWS = [
  { id: 'live', name: 'Live' },
  { id: 'solar', name: 'Solar system' },
  { id: 'needs', name: 'Needs you' },
  { id: 'usage', name: 'Usage' },
  { id: 'brain', name: 'Brain' },
];

export function Brain({ onHome, signedIn, me }) {
  const [view, setView] = useState(() => { try { return localStorage.getItem('hive.brain.view') || 'live'; } catch { return 'live'; } });
  const brain = useBrain(signedIn);
  const { error, loading, reload, fresh, live } = brain;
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

  return (
    <div className="brain">
      <header className="brain-top">
        <button type="button" className="brain-home" onClick={onHome} aria-label="Home"><CaretLeft weight="bold" aria-hidden="true" />Hive</button>
        <h1>Brain</h1>
        {signedIn && data && <span className={`brain-live ${live ? 'is-on' : ''}`} title={live ? 'Updating live' : 'Reconnecting; catching up every 30 seconds'}>{live ? 'Live' : 'Catching up'}</span>}
        <nav className="brain-tabs" role="tablist">
          {VIEWS.map((v) => (
            <button key={v.id} type="button" role="tab" aria-selected={view === v.id} onClick={() => pick(v.id)}>
              {v.name}{v.id === 'needs' && waiting.length + unread ? <span className="brain-count">{waiting.length + unread}</span> : null}
            </button>
          ))}
        </nav>
      </header>
      <main className="brain-body">
        {!signedIn && <Empty title="Sign in to see the brain">It shows your household&apos;s work, so it needs your Hive account.</Empty>}
        {signedIn && loading && <Empty title="Loading the brain…" />}
        {signedIn && error && <Empty title="The brain could not load">{String(error.message || error)} <button type="button" onClick={reload}>Try again</button></Empty>}
        {data && view === 'live' && <Live data={data} me={me} now={now} />}
        {data && view === 'solar' && <Solar data={data} fresh={fresh} now={now} me={me} />}
        {data && view === 'needs' && <NeedsYou items={waiting} held={held} now={now} msgs={msgs} letters={letters} nodes={data.nodes} onDone={brain.markDone} onHold={brain.markHeld} />}
        {data && view === 'usage' && <Usage data={data} now={now} />}
        {data && view === 'brain' && <Knowledge rows={data.knowledge} onChanged={reload} />}
      </main>
    </div>
  );
}

function Empty({ title, children }) {
  return <div className="brain-empty"><h2>{title}</h2>{children ? <p>{children}</p> : null}</div>;
}

const short = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

const STATUS = { working: 'Working', waiting: 'Waiting on you', idle: 'Idle', done: 'Done', failed: 'Failed' };

/* ---------- Solar system ---------- */

const EVENT_NAME = { subagent_start: 'Subagent started', subagent_stop: 'Subagent finished', start: 'Started', prompt: 'Asked', reply: 'Replied', note: 'Note', learned: 'Learned', done: 'Finished', decision: 'Decided', update: 'Update', answered: 'You answered', end: 'Ended' };

/**
 * The brain's solar system, drawn exactly as Hive TV draws it (SolarCanvas):
 * every project as a planet, the quiet ones dimmed, live sessions as moons
 * haloed by whose move it is, and a comet whenever something reports. Tap a
 * planet for its sessions, a moon for that session.
 */
const SKY_W = 1040, SKY_H = 872;
function Solar({ data, fresh, now, me }) {
  const nodes = data.nodes;
  const P = useMemo(() => planets(nodes, data.events, now, { edges: data.edges }), [nodes, data.events, data.edges, now]);
  const fire = useRef(null);
  const seen = useRef(null);
  const [pick, setPick] = useState(null); // { kind: 'planet' | 'moon', id }
  useEffect(() => {
    // The first pass only learns what already happened; later ones fire.
    const first = !seen.current;
    seen.current ??= new Set();
    for (const e of fresh) {
      if (seen.current.has(e.id)) continue;
      seen.current.add(e.id);
      if (!first) fire.current?.(fireFor(e, nodes, P));
    }
  }, [fresh, nodes]); // eslint-disable-line react-hooks/exhaustive-deps

  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const sys = useMemo(() => system(nodes, data.edges), [nodes, data.edges]);
  const planetOf = (id) => sys.find((p) => p.node.id === id || p.moons.some((m) => m.node.id === id));
  const node = pick ? byId.get(pick.id) : null;
  const planet = pick ? planetOf(pick.id) : null;
  const subsOf = (id) => nodes.filter((n) => n.parent_id === id && n.kind === 'subagent');

  return (
    <div className="solar-tv">
      <div className="solar-sky">
        <SolarCanvas planets={P} fireRef={fire} width={SKY_W} height={SKY_H} className="solar-canvas" onPick={(h) => setPick(h)} />
      </div>
      <aside className="solar-side">
        {node && (pick.kind === 'moon' || MOON_KINDS.has(node.kind) || node.kind === 'subagent') ? (
          <SessionCard node={node} planet={planet?.node} nodes={nodes} events={data.events} subs={subsOf(node.id)} me={me} now={now}
            onPick={(id) => setPick({ kind: 'moon', id })} onBack={() => setPick(planet ? { kind: 'planet', id: planet.node.id } : null)} />
        ) : planet ? (
          <div className="session-card">
            <button type="button" className="side-back" onClick={() => setPick(null)}><CaretLeft weight="bold" aria-hidden="true" />All projects</button>
            <p className="card-kind">{planet.node.kind === 'repo' ? 'Repository' : planet.node.kind === 'app' ? 'App' : 'Project'}</p>
            <h2>{label(planet.node)}</h2>
            <ul className="brain-list">
              {[...planet.moons].sort((a, b) => String(b.node.last_seen_at).localeCompare(String(a.node.last_seen_at))).slice(0, 30).map((m) => (
                <li key={m.node.id}>
                  <button type="button" className="row" onClick={() => setPick({ kind: 'moon', id: m.node.id })}>
                    <span className={`dot st-${m.node.status}`} aria-hidden="true" />
                    <span className="grow">{m.node.title}</span>
                    <span className="muted">{ago(m.node.last_seen_at, now)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <div className="session-card">
            <h2>Projects</h2>
            <p className="muted small">Tap a planet or a moon. Dimmed planets have nothing working right now.</p>
            <ul className="brain-list">
              {P.map((p) => (
                <li key={p.id}>
                  <button type="button" className={`row ${p.dim ? 'is-dim' : ''}`} onClick={() => setPick({ kind: 'planet', id: p.id })}>
                    <span className="swatch" style={{ background: p.color || '#7c8cff' }} aria-hidden="true" />
                    <span className="grow">{p.name}</span>
                    <span className="muted">{p.active ? `${p.active} working` : 'quiet'}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </aside>
    </div>
  );
}

const KIND = { session: 'Claude Code session', thread: 'Project thread', chat: 'claude.ai chat', task: 'Commit', subagent: 'Subagent' };

/* The sky's instruments: what's running, how busy the last day was, and a replay's clock. */
const MOON_KINDS = new Set(['session', 'chat', 'thread', 'task']);

function SessionCard({ node, planet, nodes, events, subs, me, now, onPick, onBack }) {
  const list = eventsFor(events, node.id, 12);
  // A few words on what each event did, then the full summary when it says more.
  const lineOf = (e) => {
    const head = (e.type !== 'prompt' && headline(e, { node, events })) || EVENT_NAME[e.type] || e.type;
    const sum = String(e.summary || '').trim();
    const said = head.replace(/…$/, '').toLowerCase();
    return { head, more: sum && !sum.toLowerCase().includes(said) ? sum : '' };
  };
  const next = list.find((e) => e.next_owner);
  const href = linkFor(node, nodes);
  const parent = node.kind === 'subagent' ? nodes.find((n) => n.id === node.parent_id) : null;
  const where = node.attrs?.url?.includes('/project/') ? 'Open the thread' : href?.includes('github.com') ? 'Open on GitHub' : node.kind === 'subagent' ? 'Open its session' : 'Open in Claude';
  return (
    <div className="session-card">
      <button type="button" className="side-back" onClick={onBack}><CaretLeft weight="bold" aria-hidden="true" />{parent ? short(parent.title, 30) : planet ? label(planet) : 'Back'}</button>
      <p className="card-kind">{KIND[node.kind] ?? node.kind}</p>
      <h2>{node.title}</h2>
      <p className="muted">
        <span className={`dot st-${node.status}`} aria-hidden="true" /> {STATUS[node.status] ?? node.status} · seen {ago(node.last_seen_at, now)} ago
        {me && node.owner_id && node.owner_id !== me ? ' · a housemate’s' : ''}{node.visibility === 'private' ? ' · private' : ''}
      </p>
      {href ? <p><a className="btn" href={href} target="_blank" rel="noreferrer">{where}</a></p>
        : (node.kind === 'session' || node.kind === 'chat') && <p className="muted small">No link yet: it started before the brain kept them.</p>}
      {next?.next_line && <p className={`next next-${next.next_owner}`}><b>{next.next_owner === 'you' ? 'YOU' : next.next_owner === 'claude' ? 'CLAUDE' : 'NOTHING'}:</b> {next.next_line}</p>}
      {node.attrs?.branch && <p className="muted">Branch <code>{node.attrs.branch}</code></p>}
      {node.attrs?.commit && <p className="muted">Commit <code>{node.attrs.commit}</code></p>}
      {subs.length > 0 && (
        <>
          <h3 className="side-sub">Subagents</h3>
          <ul className="brain-list">
            {subs.map((x) => (
              <li key={x.id}>
                <button type="button" className="row" onClick={() => onPick(x.id)}>
                  <span className={`dot st-${x.status}`} aria-hidden="true" />
                  <span className="grow">{x.title}</span>
                  <span className="muted">{ago(x.last_seen_at, now)}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {list.length > 0 && (
        <ol className="timeline">
          {list.map((e) => (
            <li key={e.id}>
              <span className="when">{ago(e.at, now)}</span>
              <span><b>{lineOf(e).head}</b>{lineOf(e).more ? ` · ${lineOf(e).more}` : ''}{e.next_line ? <em className="tl-next"> {e.next_owner === 'you' ? 'You' : e.next_owner === 'claude' ? 'Claude' : ''}{e.next_owner && e.next_owner !== 'nothing' ? ': ' : ''}{e.next_line}</em> : null}</span>
            </li>
          ))}
        </ol>
      )}
      {!list.length && <p className="muted">No events in the last two weeks.</p>}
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

function Knowledge({ rows, onChanged }) {
  const [q, setQ] = useState('');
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
