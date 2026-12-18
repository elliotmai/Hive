import { headline } from './brainHeadline';
import { label, ago, linkFor, eventsFor } from './brainModel';
import { CaretLeft } from '@phosphor-icons/react';

/* One session's card: what it is, where to open it, whose move it is, its subagents and its last events. */
const short = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const STATUS = { working: 'Working', waiting: 'Waiting on you', idle: 'Idle', done: 'Done', failed: 'Failed' };
const EVENT_NAME = { subagent_start: 'Subagent started', subagent_stop: 'Subagent finished', start: 'Started', prompt: 'Asked', reply: 'Replied', note: 'Note', learned: 'Learned', done: 'Finished', decision: 'Decided', update: 'Update', answered: 'You answered', end: 'Ended' };

const KIND = { session: 'Claude Code session', thread: 'Project thread', chat: 'claude.ai chat', task: 'Commit', subagent: 'Subagent' };


export function SessionCard({ node, planet, nodes, events, subs, me, now, onPick, onBack }) {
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

