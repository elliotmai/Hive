import { useState, useSyncExternalStore } from 'react';
import { callApi } from '@/data/api';
import { useToast } from '@/context/ToastContext';
import { UI } from './glyphs';
import { mergeTodos } from '@/lib/agenda';
import { useWidgetActions } from './live';
import { getAsks, subscribeAsks } from './brainBadge';
import { ago as askAge } from './brainModel';
import { notesFeed, tasksFeed, useSensorsFeed, useCalendarFeed, useNotesFeed, useTasksFeed, useWorkbenchFeed } from './widgetFeeds';
import { dueLabel, parseTaskLine, todayKey } from './tasksModel';
import { combinedList, focusTasks, nextEvent, notePreview, spendBar, todayAgenda, untilLabel, widgetNotes } from './widgetModel';
import { colorOf, timeLabel } from './calendarModel';

/*
 * The widgets for Hive's own tools: Calendar, Tasks, Notes and the Workshop
 * (Claude's workbench). They read their own feeds (widgetFeeds.js) instead of
 * the board's, and the shared pieces (Scroll, Check, Empty) come in from
 * widgets.jsx as props so this file doesn't import that one back.
 */

/** Tick or untick one of your Hive tasks: shows it at once, puts it back if it can't save, offers Undo. */
function useTickTask() {
  const { toast } = useToast();
  const tick = async (t) => {
    if (!t.mine) return;
    const done = !t.done;
    const set = (v) => tasksFeed.patch((s) => ({ ...s, tasks: s.tasks.map((x) => (x.id === t.id ? { ...x, done: v } : x)) }));
    set(done);
    const r = await callApi('/api/tasks', { method: 'PATCH', body: { id: t.id, done } });
    if (!r.ok) { set(!done); toast(r.data?.error || `Couldn’t update ${t.title}`, { type: 'error', duration: 5000 }); }
    else if (done) toast(`${t.title} done`, { duration: 5000, action: { label: 'Undo', onClick: () => tick({ ...t, done: true }) } });
  };
  return tick;
}

/** Shown instead of a body when the feed has nothing real: signed out, a shared screen, or an error. */
function Gate({ feed, Empty, children }) {
  if (!feed.ready && !feed.error) return <span className="widget-wait">Loading</span>;
  if (!feed.ready) return <Empty big="Not available" sub={feed.error} />;
  return children;
}

const stamp = (e) => (e.allDay ? 'All day' : timeLabel(e));

/* ---------- calendar ---------- */

export const makeCalendar = ({ Scroll, Empty }) => ({
  Agenda({ onOpen, now, size }) {
    const f = useCalendarFeed();
    return (
      <Gate feed={f} Empty={Empty}>
        {(() => {
          const list = todayAgenda(f.events, now);
          if (!list.length) {
            const n = nextEvent(f.events, now);
            return <Empty big="Nothing today" sub={n ? `Next: ${n.event.title}, ${untilLabel(n.mins, n.event.start, now).toLowerCase()}` : 'The week is clear'} />;
          }
          return (
            <>
              <div className="w-count"><b>{list.length}</b> {list.length === 1 ? 'event' : 'events'} today</div>
              <Scroll label="Today's events">
                <ul className="w-list">
                  {list.map((e) => (
                    <li key={e.key || e.id}>
                      <button className="w-act w-link" onClick={() => onOpen()}>
                        <span className="w-dot" style={{ background: colorOf(e.color) }} aria-hidden="true" />
                        <span className="w-when">{stamp(e)}</span>
                        <span className="w-text">{e.title}{size !== 's' && (e.location || (!e.mine && e.owner)) && <small>{[e.location, !e.mine && e.owner].filter(Boolean).join(', ')}</small>}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </Scroll>
            </>
          );
        })()}
      </Gate>
    );
  },
  NextUp({ onOpen, now }) {
    const f = useCalendarFeed();
    return (
      <Gate feed={f} Empty={Empty}>
        {(() => {
          const n = nextEvent(f.events, now);
          if (!n) return <Empty big="All clear" sub="No events this week" />;
          const e = n.event;
          return (
            <button className="w-act w-next" onClick={() => onOpen()}>
              <span className="w-when">{untilLabel(n.mins, e.start, now)}</span>
              <span className="w-mid">{e.title}</span>
              <span className="w-sub">{[timeLabel(e), e.location].filter(Boolean).join(', ')}</span>
            </button>
          );
        })()}
      </Gate>
    );
  },
});

/* ---------- tasks ---------- */

export const makeTasks = ({ Scroll, Empty, Check }) => ({
  List({ size }) {
    const f = useTasksFeed();
    const { toast } = useToast();
    const [text, setText] = useState('');
    const today = todayKey();
    const tick = useTickTask();
    const add = async (e) => {
      e.preventDefault();
      const { title, due } = parseTaskLine(text, new Date());
      if (!title) return;
      setText('');
      const acct = (f.accounts || []).find((a) => a.status === 'ok');
      const r = await callApi('/api/tasks', { method: 'POST', body: { title, due, accountId: acct?.id } });
      if (!r.ok) { setText(text); toast(r.data?.error || 'Couldn’t add that', { type: 'error', duration: 5000 }); return; }
      toast(`${title} added`);
      tasksFeed.refresh();
    };
    return (
      <Gate feed={f} Empty={Empty}>
        {(() => {
          const t = focusTasks(f.tasks, today);
          return (
            <>
              <div className="w-count">{t.open ? <><b>{t.list.length}</b> to do{t.late.length > 0 && <span className="w-warn">, {t.late.length} late</span>}</> : <b>All clear</b>}</div>
              {t.list.length ? (
                <Scroll label="Tasks due this week">
                  <ul className="w-list">
                    {t.list.map((x) => (
                      <Check key={x.id} on={!!x.done} label={x.title} onToggle={() => tick(x)} sub={[dueLabel(x.due, today), !x.mine && x.owner].filter(Boolean).join(', ')} tone={x.due < today ? 'w-warn' : ''}>{x.title}</Check>
                    ))}
                  </ul>
                </Scroll>
              ) : <Empty big="Nothing due" sub={t.rest ? `${t.rest} with a later date or none` : 'Add one below'} />}
              {size !== 's' && (
                <form className="w-add" onSubmit={add}>
                  <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a task, like “call vet Fri”" aria-label="Add a task" enterKeyHint="done" />
                  <button className="w-act" disabled={!text.trim()} aria-label="Add"><UI.plus /></button>
                </form>
              )}
            </>
          );
        })()}
      </Gate>
    );
  },
  /** Hive tasks, farm chores and LearnLeaf work in one list; each tick goes to the app that owns it. */
  Combined({ data, now, size }) {
    const f = useTasksFeed();
    const act = useWidgetActions();
    const tick = useTickTask();
    const rows = combinedList({
      today: todayKey(now),
      tasks: f.ready ? f.tasks : [],
      chores: data?.chores || [],
      school: mergeTodos({ learnleaf: data?.tasks, subjects: data?.subjects, google: [] }, now).filter((t) => t.source === 'learnleaf'),
      schoolDone: data?.todosDone || [],
      google: data?.gtasks || [],
      googleDone: data?.todosDone || [],
    });
    const toggle = (r) => (r.kind === 'chore' ? act.chore(r.item)
      : r.kind === 'school' ? act.todo(r.item, r.done)
      : r.kind === 'google' ? act.todo({ key: `g:${r.item.list}:${r.item.id}`, source: 'google', id: r.item.id, list: r.item.list, name: r.item.title }, r.done)
      : tick(r.item));
    const left = rows.filter((r) => !r.done), late = left.filter((r) => r.late).length;
    if (!rows.length) return <Empty big="All clear" sub="No tasks, chores or schoolwork due" />;
    return (
      <>
        <div className="w-count">{left.length ? <><b>{left.length}</b> to do{late > 0 && <span className="w-warn">, {late} late</span>}</> : <b>All done</b>}</div>
        <Scroll label="Tasks, chores and schoolwork">
          <ul className="w-list">
            {rows.map((r) => (
              <Check key={r.key} on={r.done} label={r.title} onToggle={() => toggle(r)} sub={size === 's' ? '' : r.sub} tone={r.late ? 'w-warn' : ''}>{r.title}</Check>
            ))}
          </ul>
        </Scroll>
        {f.error && !f.ready && <p className="w-note">Hive tasks aren’t showing: {f.error}</p>}
      </>
    );
  },
  Due({ onOpen }) {
    const f = useTasksFeed();
    return (
      <Gate feed={f} Empty={Empty}>
        {(() => {
          const t = focusTasks(f.tasks, todayKey());
          const n = t.late.length + t.today.length;
          const first = [...t.late, ...t.today][0];
          return (
            <button className="w-act w-next" onClick={() => onOpen()}>
              <span className={`w-big ${t.late.length ? 'w-warn' : ''}`}>{n}</span>
              <span className="w-mid">{n === 0 ? 'Nothing due today' : n === 1 ? 'task due' : 'tasks due'}</span>
              <span className="w-sub">{t.late.length ? `${t.late.length} late` : first ? first.title : t.soon.length ? `${t.soon.length} later this week` : ''}</span>
            </button>
          );
        })()}
      </Gate>
    );
  },
});

/* ---------- notes ---------- */

export const makeNotes = ({ Scroll, Empty }) => ({
  Pinned({ onOpen, size }) {
    const f = useNotesFeed();
    return (
      <Gate feed={f} Empty={Empty}>
        {(() => {
          const all = widgetNotes(f.notes);
          if (!all.length) return <Empty big="No notes yet" sub="Write one in Notes" />;
          const pinned = all.filter((n) => n.pinned);
          const list = pinned.length ? pinned : all.slice(0, 8);
          return (
            <Scroll label={pinned.length ? 'Pinned notes' : 'Recent notes'}>
              <ul className="w-list w-notes">
                {list.map((n) => (
                  <li key={n.id}>
                    <button className="w-act w-link" onClick={() => onOpen()}>
                      <span className="w-text"><b>{n.title || notePreview(n) || 'Untitled'}</b>{size !== 's' && n.title && notePreview(n) && <small>{notePreview(n)}</small>}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </Scroll>
          );
        })()}
      </Gate>
    );
  },
  Quick() {
    const f = useNotesFeed();
    const { toast } = useToast();
    const [text, setText] = useState('');
    const save = async (e) => {
      e.preventDefault();
      const body = text.trim();
      if (!body) return;
      setText('');
      const r = await callApi('/api/notes', { method: 'POST', body: { body } });
      if (!r.ok) { setText(body); toast(r.data?.error || 'Couldn’t save that note', { type: 'error', duration: 5000 }); return; }
      toast('Note saved');
      notesFeed.refresh();
    };
    return (
      <Gate feed={f} Empty={Empty}>
        <form className="w-quick" onSubmit={save}>
          <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Jot something down" aria-label="Quick note"
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save(e); }} />
          <button className="w-act" disabled={!text.trim()}>Save note</button>
        </form>
      </Gate>
    );
  },
});

/* ---------- the workbench ---------- */

export const makeWorkbench = ({ Scroll, Empty }) => ({
  Thinking({ now, size, onOpen }) {
    const f = useWorkbenchFeed();
    return (
      <Gate feed={f} Empty={Empty}>
        {(() => {
          const stream = (f.stream || []).slice(0, size === 's' ? 1 : 5);
          if (!f.thinking && !stream.length) return <Empty big="Quiet right now" sub="Nothing on the bench" />;
          return (
            <>
              <p className="w-think">{f.thinking || stream[0]?.text}</p>
              {size !== 's' && stream.length > 0 && (
                <Scroll label="Recent thoughts">
                  <ul className="w-list w-stream">
                    {stream.slice(f.thinking ? 0 : 1).map((s) => (
                      <li key={s.at}><button className="w-act w-link" onClick={() => onOpen()}><span className="w-when">{ago(s.at, now)}</span><span className="w-text">{s.text}</span></button></li>
                    ))}
                  </ul>
                </Scroll>
              )}
            </>
          );
        })()}
      </Gate>
    );
  },
  Spend({ onOpen }) {
    const f = useWorkbenchFeed();
    return (
      <Gate feed={f} Empty={Empty}>
        {(() => {
          const s = spendBar(f.spend);
          if (!s) return <Empty big="No spend yet" sub="Claude hasn’t reported today" />;
          return (
            <button className="w-act w-next" onClick={() => onOpen()}>
              <span className={`w-big ${s.over ? 'w-warn' : ''}`}>${f.spend.today.toFixed(2)}</span>
              <span className="w-bar" role="img" aria-label={`${s.pct}% of today’s target`}><i style={{ width: `${s.pct}%` }} className={s.over ? 'is-over' : ''} /></span>
              <span className="w-sub">of ${f.spend.target.toFixed(2)} today{f.spend.cycles ? `, ${f.spend.cycles} cycles` : ''}</span>
            </button>
          );
        })()}
      </Gate>
    );
  },
});

function ago(at, now) {
  const m = Math.max(0, Math.round((now - new Date(at)) / 60000));
  return m < 1 ? 'Now' : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
}

/* ---------- Needs you (Brain) ---------- */

export const makeNeeds = ({ Scroll, Empty }) => ({
  Asks({ onOpen, now, size }) {
    // The look Hive already makes for the Brain icon; nothing more is asked of Brain.
    const a = useSyncExternalStore(subscribeAsks, getAsks, getAsks);
    if (!a) return <Empty big="Not available" sub="Sign in to Hive to see this." />;
    const n = a.items.length + a.messages;
    if (!n) return <Empty big="Nothing waiting" sub="Claude has what it needs from you" />;
    return (
      <>
        <div className="w-count"><b>{n}</b> waiting on you</div>
        <Scroll label="Waiting on you">
          <ul className="w-list w-asks">
            {a.items.map((i) => (
              <li key={i.id}>
                <button className="w-act w-link" onClick={() => onOpen()}>
                  <span className="w-text"><b>{i.title}</b>{size !== 's' && i.line && <small>{i.line}</small>}<small className={i.stale ? 'w-warn' : ''}>{askAge(i.at, now.getTime()) === 'now' ? 'Just now' : `${askAge(i.at, now.getTime())} ago`}{i.stale ? ', old' : ''}</small></span>
                </button>
              </li>
            ))}
            {a.messages > 0 && (
              <li><button className="w-act w-link" onClick={() => onOpen()}><span className="w-text"><b>{a.messages === 1 ? '1 message' : `${a.messages} messages`}</b><small>Unread in Brain</small></span></button></li>
            )}
          </ul>
        </Scroll>
      </>
    );
  },
});

/* ---------- House Sensors ---------- */

export const makeSensors = ({ Scroll, Empty }) => ({
  Temps({ onOpen, size }) {
    const f = useSensorsFeed();
    return (
      <Gate feed={f} Empty={Empty}>
        {(() => {
          const { rows, quiet, mins } = f.sensors || { rows: [], quiet: true, mins: null }; // children run before Gate decides
          if (!rows.length) return <Empty big="No readings" sub="House Sensors hasn’t reported" />;
          const shown = size === 's' ? rows.slice(0, 3) : rows;
          return (
            <>
              <div className="w-count">{quiet ? <span className="w-warn">{mins == null ? 'No recent reading' : `Quiet for ${mins >= 120 ? `${Math.round(mins / 60)} hr` : `${mins} min`}`}</span> : <>{rows.length} {rows.length === 1 ? 'sensor' : 'sensors'}, {mins < 2 ? 'just now' : `${mins} min ago`}</>}</div>
              <Scroll label="Sensor temperatures">
                <ul className="w-list w-sensors">
                  {shown.map((r) => (
                    <li key={r.id}>
                      <button className="w-act w-link" onClick={() => onOpen()}>
                        <span className="w-dot" style={{ background: r.color || undefined }} aria-hidden="true" />
                        <span className="w-text">{r.name}</span>
                        <span className={`w-temp ${quiet ? 'is-quiet' : ''}`}>{r.f}°</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </Scroll>
            </>
          );
        })()}
      </Gate>
    );
  },
});
