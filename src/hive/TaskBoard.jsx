import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AirplaneTilt, Archive, ArrowBendUpLeft, Barn, BookOpen, Briefcase, CaretRight, Check, CheckCircle, Circle, CookingPot, Cow, Folder, Heart, House,
  HandGrabbing, Plus, ShoppingCart, Trash, Tray, Tree, UserSwitch, Wrench, X,
} from '@phosphor-icons/react';
import { callApi } from '@/data/api';
import { DetailSheet } from './shell';
import { backlogGroups, boardTasks, columnsOf, countBy, dueLabel, eventText, filterTasks, initials, ownerChange, ownerName, pullChange, statusLabel, statusOf, STATUSES } from './tasksModel';

/**
 * The household side of Tasks: Board (four statuses), Backlog (the shared pile
 * anyone pulls from), the task sheet, reassigning, moving, bulk changes and
 * projects. Tasks.jsx owns the data and the Deck; this file draws the rest.
 *
 * A task is private (yours) or a household task (everyone can change it). Its
 * owner is a person or the household. Every change has an Undo.
 */
export const PROJECT_ICONS = {
  folder: Folder, house: House, barn: Barn, 'cooking-pot': CookingPot, 'airplane-tilt': AirplaneTilt, 'shopping-cart': ShoppingCart,
  wrench: Wrench, tree: Tree, heart: Heart, briefcase: Briefcase, cow: Cow, 'book-open': BookOpen,
};
const PROJECT_COLORS = ['#b5473a', '#2a5890', '#2c6a43', '#8e3553', '#0e5c55', '#4a5058', '#6b4fa0', '#a0522d'];
const FACE_COLORS = ['#2a5890', '#8e3553', '#0e5c55', '#6b4fa0', '#4a5058', '#a0522d'];
const HOLD_MS = 480;

const faceColor = (id) => FACE_COLORS[[...String(id || '')].reduce((n, c) => n + c.charCodeAt(0), 0) % FACE_COLORS.length];
const soft = (l) => (/^(Today|Tomorrow|Yesterday)$/.test(l) ? l.toLowerCase() : l);

/** A face for a person, or the house for the whole household. */
export function Face({ task, me, members, size = 30 }) {
  const name = ownerName(task, me, members);
  const id = task.pool ? task.assignee_id : (task.mine ? me : null);
  if (task.pool && !task.assignee_id) {
    return <span className="tb-face is-house" style={{ '--sz': `${size}px` }} title="Household" role="img" aria-label="Household"><House weight="bold" aria-hidden="true" /></span>;
  }
  return <span className="tb-face" style={{ '--sz': `${size}px`, '--c': faceColor(id || task.owner) }} title={name} role="img" aria-label={name}>{initials(name === 'You' ? (members.find((m) => m.id === me)?.name || 'Me') : name)}</span>;
}

export function ProjectDot({ project }) {
  if (!project) return null;
  return <span className="tb-proj"><i style={{ background: project.color }} aria-hidden="true" />{project.name}</span>;
}

/** The API call every change goes through, with a plain error. */
export async function send(method, body, path = '/api/tasks') {
  const r = await callApi(path, { method, body });
  if (!r.ok) throw new Error(r.data?.error || 'Couldn’t save that. Try again.');
  return r.data || {};
}

/** What a change does to a task on screen right away (the server's answer settles it). */
export function applyLocal(t, change, me, members) {
  const n = { ...t };
  if ('status' in change) { n.status = change.status; n.done = change.status === 'done'; n.done_at = n.done ? new Date().toISOString() : null; }
  else if ('done' in change) { n.done = change.done; n.status = change.done ? 'done' : (t.status === 'done' ? 'todo' : t.status); n.done_at = change.done ? new Date().toISOString() : null; }
  if ('project_id' in change) n.project_id = change.project_id;
  if (change.owner === 'me') { n.mine = true; if (n.pool) n.assignee_id = me; }
  else if (change.owner === 'household') { n.pool = true; n.assignee_id = null; n.mine = false; n.owner = 'Household'; }
  else if (change.owner) { n.pool = true; n.assignee_id = change.owner; n.mine = change.owner === me; n.owner = members.find((m) => m.id === change.owner)?.name || 'Someone'; }
  return n;
}

/** The change that puts a task's status, project and owner back as they were. */
export function revertOf(t, change) {
  const back = {};
  if ('status' in change || 'done' in change) back.status = statusOf(t);
  if ('project_id' in change) back.project_id = t.project_id || null;
  if (change.owner) back.owner = t.pool ? (t.assignee_id ? (t.mine ? 'me' : t.assignee_id) : 'household') : 'me';
  return back;
}

/* ---------------------------------------------------------------- views -- */

/** A task as a card: tick, name, project, due and owner. Press and hold to start selecting. */
function TaskCard({ t, data, today, selecting, picked, onOpen, onTick, onHold, onToggle, draggable, onDragStart }) {
  const hold = useRef(null);
  const held = useRef(false);
  const project = data.projects.find((p) => p.id === t.project_id);
  const done = statusOf(t) === 'done';
  const clear = () => { clearTimeout(hold.current); hold.current = null; };
  const down = (e) => {
    if (selecting || e.button > 0) return;
    held.current = false;
    const x = e.clientX, y = e.clientY;
    hold.current = setTimeout(() => { held.current = true; navigator.vibrate?.(10); onHold(t); }, HOLD_MS);
    e.currentTarget.dataset.px = `${x},${y}`;
  };
  const move = (e) => {
    const [x, y] = (e.currentTarget.dataset.px || '').split(',').map(Number);
    if (hold.current && Math.abs(e.clientX - x) + Math.abs(e.clientY - y) > 8) clear();
  };
  const click = () => {
    if (held.current) { held.current = false; return; }
    if (selecting) onToggle(t); else onOpen(t);
  };
  return (
    <li className={`tb-card${done ? ' is-done' : ''}${picked ? ' is-picked' : ''}`} draggable={draggable} onDragStart={onDragStart}>
      {selecting
        ? <span className={`tb-pick${picked ? ' on' : ''}`} aria-hidden="true">{picked && <Check weight="bold" />}</span>
        : <button type="button" className="tsk-tick" onClick={() => onTick(t)} aria-label={done ? `Mark “${t.title}” not done` : `Mark “${t.title}” done`} aria-pressed={done}>
          {done ? <CheckCircle weight="fill" aria-hidden="true" /> : <Circle weight="bold" aria-hidden="true" />}
        </button>}
      <button type="button" className="tb-body" onClick={click} onPointerDown={down} onPointerMove={move} onPointerUp={clear} onPointerCancel={clear} onContextMenu={(e) => selecting || e.preventDefault()}
        aria-pressed={selecting ? picked : undefined}>
        <span className="tsk-title">{t.title}</span>
        <span className="tsk-meta">
          <ProjectDot project={project} />
          {t.due && <b className={t.due < today && !done ? 'is-late' : ''}>{soft(dueLabel(t.due, today))}</b>}
        </span>
      </button>
      <Face task={t} me={data.me.id} members={data.members} />
    </li>
  );
}

const SELECT_HINT = 'Tap tasks to pick them';

/** Board: one status at a time on a phone, four columns on a wide screen (drag a card to move it). */
export function Board({ data, tasks, today, wide, ctl }) {
  const [status, setStatus] = useState('doing');
  const [over, setOver] = useState(null);
  const cols = useMemo(() => columnsOf(tasks), [tasks]);
  const counts = useMemo(() => countBy(tasks), [tasks]);
  const cardProps = (t) => ({
    t, data, today, selecting: ctl.selecting, picked: ctl.picked.has(t.id), onOpen: ctl.open, onTick: ctl.tick, onHold: ctl.hold, onToggle: ctl.toggle,
    draggable: wide && !ctl.selecting, onDragStart: (e) => { e.dataTransfer.setData('text/plain', t.id); e.dataTransfer.effectAllowed = 'move'; },
  });
  const drop = (key) => (e) => {
    e.preventDefault(); setOver(null);
    const id = e.dataTransfer.getData('text/plain');
    const t = tasks.find((x) => x.id === id);
    if (t && statusOf(t) !== key) ctl.change([t], { status: key }, `Moved to ${statusLabel(key)}: ${t.title}`);
  };
  const empty = (k) => <li className="tb-empty">{k === 'done' ? 'Nothing finished lately.' : k === 'backlog' ? 'Nothing waiting. Add to the backlog from the Backlog tab.' : 'Nothing here.'}</li>;

  if (wide) {
    return (
      <div className="tb-cols">
        {cols.map((c) => (
          <section key={c.key} className={`tb-col${over === c.key ? ' is-over' : ''}`} aria-label={c.label}
            onDragOver={(e) => { e.preventDefault(); setOver(c.key); }} onDragLeave={() => setOver((o) => (o === c.key ? null : o))} onDrop={drop(c.key)}>
            <h3>{c.label}<span>{c.tasks.length}</span></h3>
            <ul>{c.tasks.length ? c.tasks.map((t) => <TaskCard key={t.id} {...cardProps(t)} />) : empty(c.key)}</ul>
          </section>
        ))}
      </div>
    );
  }
  const col = cols.find((c) => c.key === status);
  return (
    <div className="tb-phone">
      <div className="tb-tabs" role="tablist" aria-label="Status">
        {STATUSES.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={status === k} className={status === k ? 'on' : ''} onClick={() => setStatus(k)}>{label}<em>{counts[k]}</em></button>
        ))}
      </div>
      <ul className="tb-list hs-card" role="tabpanel">{col.tasks.length ? col.tasks.map((t) => <TaskCard key={t.id} {...cardProps(t)} />) : empty(col.key)}</ul>
      {!ctl.selecting && col.tasks.length > 0 && <p className="tsk-hint tb-hint">Tap a task to change it. Press and hold to pick several.</p>}
      {ctl.selecting && <p className="tsk-hint tb-hint">{SELECT_HINT}</p>}
    </div>
  );
}

/** Backlog: the shared pile, by project. Pull a task onto yourself; take a household one nobody owns. */
export function Backlog({ data, tasks, today, ctl }) {
  const groups = useMemo(() => backlogGroups(tasks, data.projects), [tasks, data.projects]);
  if (!groups.length) {
    return <div className="tsk-empty tb-quiet"><Tray weight="duotone" aria-hidden="true" /><h2>The backlog is empty</h2><p>Type a task in the bar below and it waits here until someone pulls it.</p></div>;
  }
  return (
    <div className="tb-backlog">
      <p className="tb-intro">Anyone can pull from here. A pulled task moves to To do with your name on it.</p>
      {groups.map((g) => (
        <section key={g.key} className="tsk-group">
          <h2>{g.project ? <ProjectDot project={g.project} /> : 'No project'}<span>{g.tasks.length}</span></h2>
          <ul className="hs-card">
            {g.tasks.map((t) => {
              const free = t.pool && !t.assignee_id;
              return (
                <li key={t.id} className="tb-card tb-brow">
                  <button type="button" className="tb-body" onClick={() => (ctl.selecting ? ctl.toggle(t) : ctl.open(t))}>
                    <span className="tsk-title">{t.title}</span>
                    <span className="tsk-meta">
                      {free && <span>Household</span>}
                      {t.due && <b className={t.due < today ? 'is-late' : ''}>{soft(dueLabel(t.due, today))}</b>}
                    </span>
                  </button>
                  {!free && !t.mine && <Face task={t} me={data.me.id} members={data.members} />}
                  {!t.mine && <button type="button" className="tb-pull" onClick={() => ctl.change([t], pullChange(t), `Pulled: ${t.title}`)}><HandGrabbing weight="bold" aria-hidden="true" />{free ? 'Take it' : 'Pull'}</button>}
                  {t.mine && <button type="button" className="tb-pull is-mine" onClick={() => ctl.change([t], { status: 'todo' }, `Moved to To do: ${t.title}`)}>Start</button>}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------- choosers -- */

/** A small sheet with one choice per row. */
export function Chooser({ title, status, options, onPick, onClose }) {
  return (
    <DetailSheet app="hivetasks" title={title} status={status} onClose={onClose}>
      <ul className="tb-choices">
        {options.map((o) => (
          <li key={o.key}>
            <button type="button" className={`tb-choice${o.on ? ' on' : ''}`} onClick={() => { onClose(); onPick(o.key); }}>
              {o.lead}
              <span className="tb-choice-text"><b>{o.label}</b>{o.hint && <small>{o.hint}</small>}</span>
              {o.on && <CheckCircle weight="fill" aria-hidden="true" />}
            </button>
          </li>
        ))}
      </ul>
    </DetailSheet>
  );
}

/** Who can have a task: you, each housemate, the household, or back to the backlog. */
export function ownerOptions(data, { current, backlog = true } = {}) {
  const house = Boolean(data.me.householdId);
  const opts = [{ key: 'me', label: 'Me', hint: data.me.name || 'Yours', lead: <span className="tb-face" style={{ '--sz': '36px', '--c': faceColor(data.me.id) }}>{initials(data.me.name || 'Me')}</span>, on: current === 'me' }];
  if (!house) return opts;
  for (const m of data.members) {
    if (m.id === data.me.id) continue;
    opts.push({ key: m.id, label: m.name, hint: 'Gets a quiet nudge. They can hand it back.', lead: <span className="tb-face" style={{ '--sz': '36px', '--c': faceColor(m.id) }}>{initials(m.name)}</span>, on: current === m.id });
  }
  opts.push({ key: 'household', label: 'Household', hint: 'Nobody owns it. Anyone can take it.', lead: <span className="tb-face is-house" style={{ '--sz': '36px' }}><House weight="bold" aria-hidden="true" /></span>, on: current === 'household' });
  if (backlog) opts.push({ key: 'backlog', label: 'Back to the backlog', hint: 'Nobody owns it yet.', lead: <span className="tb-face is-plain" style={{ '--sz': '36px' }}><Tray weight="bold" aria-hidden="true" /></span>, on: current === 'backlog' });
  return opts;
}

export function projectOptions(data, { current, household }) {
  const list = data.projects.filter((p) => !p.archived && (!household || p.household_id));
  return [
    { key: 'none', label: 'No project', lead: <span className="tb-face is-plain" style={{ '--sz': '36px' }}><X weight="bold" aria-hidden="true" /></span>, on: !current },
    ...list.map((p) => {
      const Icon = PROJECT_ICONS[p.icon] || Folder;
      return { key: p.id, label: p.name, hint: p.household_id ? 'Household' : 'Just you', lead: <span className="tb-tile" style={{ '--t': p.color }}><Icon weight="bold" aria-hidden="true" /></span>, on: current === p.id };
    }),
  ];
}

export const statusOptions = (current) => STATUSES.map(([k, label]) => ({ key: k, label, on: current === k, lead: <span className={`tb-dot is-${k}`} aria-hidden="true" /> }));

/** The bar that appears while tasks are picked. */
export function BulkBar({ data, ctl }) {
  const [ask, setAsk] = useState(null);
  const picked = ctl.pickedTasks;
  const sure = ctl.sure;
  return (
    <>
      <div className="tb-bulk" role="toolbar" aria-label={`${picked.length} selected`}>
        <button type="button" onClick={() => setAsk('owner')} disabled={!picked.length}><UserSwitch weight="bold" aria-hidden="true" />Assign</button>
        <button type="button" onClick={() => setAsk('project')} disabled={!picked.length}><Folder weight="bold" aria-hidden="true" />Move</button>
        <button type="button" onClick={() => setAsk('status')} disabled={!picked.length}><Circle weight="bold" aria-hidden="true" />Status</button>
        <button type="button" className="is-del" onClick={() => (sure ? ctl.remove(picked) : ctl.setSure(true))} disabled={!picked.length}>
          <Trash weight="bold" aria-hidden="true" />{sure ? 'Sure?' : 'Delete'}
        </button>
        <button type="button" onClick={ctl.stop} aria-label="Stop picking"><X weight="bold" aria-hidden="true" />Done</button>
      </div>
      {ask === 'owner' && <Chooser title="Who does these?" status={`${picked.length} selected`} options={ownerOptions(data, {})} onClose={() => setAsk(null)}
        onPick={(k) => ctl.change(picked, ownerChange(null, k), `${picked.length} tasks given to ${k === 'me' ? 'you' : k === 'household' ? 'the household' : k === 'backlog' ? 'the backlog' : data.members.find((m) => m.id === k)?.name || 'them'}`)} />}
      {ask === 'project' && <Chooser title="Move to project" status={`${picked.length} selected`} options={projectOptions(data, { household: picked.some((t) => t.pool) })} onClose={() => setAsk(null)}
        onPick={(k) => ctl.change(picked, { project_id: k === 'none' ? null : k }, `${picked.length} tasks moved`)} />}
      {ask === 'status' && <Chooser title="Change status" status={`${picked.length} selected`} options={statusOptions(null)} onClose={() => setAsk(null)}
        onPick={(k) => ctl.change(picked, { status: k }, `${picked.length} tasks moved to ${statusLabel(k)}`)} />}
    </>
  );
}

/* ----------------------------------------------------------- task sheet -- */

/** One task: status, owner, project, due, notes, what happened, delete. */
export function TaskSheet({ task, data, today, ctl, onClose }) {
  const [form, setForm] = useState({ title: task.title, notes: task.notes || '', due: task.due || '' });
  const [status, setStatus] = useState(statusOf(task));
  const [owner, setOwner] = useState(null); // a pending owner choice: 'me' | 'household' | 'backlog' | id
  const [project, setProject] = useState(undefined); // undefined = unchanged
  const [ask, setAsk] = useState(null);
  const [events, setEvents] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sure, setSure] = useState(false);
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);
  useEffect(() => {
    if (!task.pool && !task.household_id) { setEvents([]); return; }
    callApi(`/api/tasks?task=${encodeURIComponent(task.id)}`).then((r) => { if (live.current) setEvents(r.ok ? r.data.events || [] : []); });
  }, [task.id, task.pool, task.household_id]);

  const nameOf = (id) => (id === data.me.id ? 'You' : data.members.find((m) => m.id === id)?.name || 'Someone');
  const curProject = data.projects.find((p) => p.id === (project === undefined ? task.project_id : project));
  const ownerKey = owner || (task.pool ? (task.assignee_id ? (task.assignee_id === data.me.id ? 'me' : task.assignee_id) : 'household') : 'me');
  const ownerText = owner === 'backlog' ? 'Backlog, nobody yet' : owner === 'household' ? 'Household' : owner === 'me' ? 'You' : owner ? nameOf(owner) : ownerName(task, data.me.id, data.members);
  const google = Boolean(task.account_id);

  const save = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) { setErr('Give the task a name.'); return; }
    const change = {};
    if (form.title.trim() !== task.title) change.title = form.title.trim();
    if (form.notes !== (task.notes || '')) change.notes = form.notes;
    if ((form.due || null) !== (task.due || null)) change.due = form.due || null;
    if (status !== statusOf(task)) change.status = status;
    if (project !== undefined) change.project_id = project;
    if (owner) Object.assign(change, ownerChange(task, owner));
    if (owner === 'backlog' && change.status === undefined) change.status = 'backlog';
    if (!Object.keys(change).length) { onClose(); return; }
    setBusy(true); setErr('');
    try { await ctl.apply([task], change, 'Task saved.', { undo: false }); onClose(); } catch (x) { if (live.current) { setBusy(false); setErr(x.message); } }
  };
  const del = () => { onClose(); ctl.remove([task]); };

  return (
    <DetailSheet app="hivetasks" title={task.title} label="Task" status={[statusLabel(statusOf(task)), ownerName(task, data.me.id, data.members), task.due ? dueLabel(task.due, today) : 'No date'].join(' · ')} onClose={onClose}>
      <form className="tb-sheet" onSubmit={save}>
        <label className="tsk-field">Name<input value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} maxLength={500} required /></label>
        <div className="tb-steps" role="radiogroup" aria-label="Status">
          {STATUSES.map(([k, label]) => <button key={k} type="button" role="radio" aria-checked={status === k} className={status === k ? 'on' : ''} onClick={() => setStatus(k)}>{label}</button>)}
        </div>
        <div className="hs-card tb-fields">
          <button type="button" className="tb-field" onClick={() => setAsk('owner')} disabled={!data.me.householdId && !task.pool}>
            <UserSwitch weight="bold" aria-hidden="true" /><span><small>Owner</small><b>{ownerText}</b></span><CaretRight weight="bold" aria-hidden="true" />
          </button>
          <button type="button" className="tb-field" onClick={() => setAsk('project')}>
            <Folder weight="bold" aria-hidden="true" /><span><small>Project</small><b>{curProject ? curProject.name : 'None'}</b></span><CaretRight weight="bold" aria-hidden="true" />
          </button>
        </div>
        {!data.me.householdId && !task.pool && <p className="tsk-hint">Join a household in Settings to give tasks to housemates.</p>}
        {google && <p className="tsk-which"><i style={{ background: 'var(--app)' }} aria-hidden="true" />On Google Tasks ({task.account}). Giving it away moves it off Google.</p>}
        <label className="tsk-field">Due<input type="date" value={form.due} onChange={(e) => setForm((f) => ({ ...f, due: e.target.value }))} /></label>
        <label className="tsk-field">Notes<textarea rows={3} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} maxLength={8000} /></label>
        {events?.length > 0 && (
          <div className="tb-activity"><h3>Activity</h3>
            <ul>{events.map((e, i) => <li key={i}>{eventText(e, nameOf)}<small>{new Date(e.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</small></li>)}</ul>
          </div>
        )}
        {err && <p className="tsk-err" role="alert">{err}</p>}
        <div className="tsk-formfoot">
          {sure
            ? <><button type="button" className="hs-btn quiet" onClick={() => setSure(false)}>Keep</button><button type="button" className="hs-btn is-danger" onClick={del}>Delete it</button></>
            : <button type="button" className="tsk-del" onClick={() => setSure(true)}><Trash weight="bold" aria-hidden="true" />Delete</button>}
          <span className="tsk-grow" />
          <button type="button" className="hs-btn quiet" onClick={onClose}>Cancel</button>
          <button type="submit" className="hs-btn" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
      {ask === 'owner' && <Chooser title="Who does this?" options={ownerOptions(data, { current: owner === 'backlog' ? 'backlog' : ownerKey })} onClose={() => setAsk(null)}
        onPick={(k) => { setOwner(k); if (k === 'backlog') setStatus('backlog'); else if (status === 'backlog' && (k === 'me' || (k !== 'household'))) setStatus('todo'); }} />}
      {ask === 'project' && <Chooser title="Project" options={projectOptions(data, { current: project === undefined ? task.project_id : project, household: task.pool || (owner && owner !== 'me') })} onClose={() => setAsk(null)}
        onPick={(k) => setProject(k === 'none' ? null : k)} />}
    </DetailSheet>
  );
}

/* ------------------------------------------------------------- projects -- */

/** Projects: add, rename, color, icon, archive; and the trash. */
export function ProjectsSheet({ data, counts, reload, onClose, setUndo }) {
  const [edit, setEdit] = useState(null); // a project, or {} for a new one
  const [trash, setTrash] = useState(null);
  useEffect(() => { callApi('/api/tasks?trash=1').then((r) => setTrash(r.ok ? r.data.trash || [] : [])); }, []);
  const house = data.projects.filter((p) => p.household_id && !p.archived);
  const mine = data.projects.filter((p) => !p.household_id && !p.archived);
  const archived = data.projects.filter((p) => p.archived);
  const row = (p) => {
    const Icon = PROJECT_ICONS[p.icon] || Folder;
    return (
      <li key={p.id}>
        <button type="button" className="tb-choice" onClick={() => setEdit(p)}>
          <span className="tb-tile" style={{ '--t': p.color }}><Icon weight="bold" aria-hidden="true" /></span>
          <span className="tb-choice-text"><b>{p.name}</b><small>{p.household_id ? 'Household' : 'Just you'}</small></span>
          <span className="tb-count">{counts[p.id] || 0}</span>
        </button>
      </li>
    );
  };
  const restore = async (t) => {
    try {
      await send('PATCH', { id: t.id, restore: true });
      setTrash((x) => (x || []).filter((y) => y.id !== t.id));
      reload();
      setUndo({ text: `Brought back: ${t.title}` });
    } catch (e) { setUndo({ text: e.message }); }
  };
  return (
    <DetailSheet app="hivetasks" title="Projects" status="Colored folders for tasks" onClose={onClose}
      actions={<button type="button" className="hs-btn" onClick={() => setEdit({})}><Plus weight="bold" aria-hidden="true" />New project</button>}>
      {house.length > 0 && <><h3 className="tb-h">Household</h3><ul className="tb-choices hs-card">{house.map(row)}</ul></>}
      {mine.length > 0 && <><h3 className="tb-h">Just mine</h3><ul className="tb-choices hs-card">{mine.map(row)}</ul></>}
      {!house.length && !mine.length && <p className="tsk-hint">No projects yet. Add one to sort tasks.</p>}
      {archived.length > 0 && <><h3 className="tb-h">Archived</h3><ul className="tb-choices hs-card">{archived.map(row)}</ul></>}
      <h3 className="tb-h">Recently deleted</h3>
      {trash?.length
        ? <ul className="tb-choices hs-card">{trash.map((t) => (
          <li key={t.id}><div className="tb-choice"><span className="tb-choice-text"><b>{t.title}</b><small>Deleted {new Date(t.deleted_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}. Gone for good after 30 days.</small></span>
            <button type="button" className="hs-btn quiet" onClick={() => restore(t)}><ArrowBendUpLeft weight="bold" aria-hidden="true" />Restore</button></div></li>
        ))}</ul>
        : <p className="tsk-hint">{trash ? 'Nothing deleted lately.' : 'Looking…'}</p>}
      {edit && <ProjectForm project={edit} canShare={Boolean(data.me.householdId)} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </DetailSheet>
  );
}

function ProjectForm({ project, canShare, onClose, onSaved }) {
  const isNew = !project.id;
  const [name, setName] = useState(project.name || '');
  const [color, setColor] = useState(project.color || PROJECT_COLORS[0]);
  const [icon, setIcon] = useState(project.icon || 'folder');
  const [shared, setShared] = useState(isNew ? canShare : Boolean(project.household_id));
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      if (isNew) await send('POST', { name, color, icon, shared }, '/api/tasks/projects');
      else await send('PATCH', { id: project.id, name, color, icon }, '/api/tasks/projects');
      onSaved();
    } catch (x) { setBusy(false); setErr(x.message); }
  };
  const archive = async () => {
    setBusy(true);
    try { await send('PATCH', { id: project.id, archived: !project.archived }, '/api/tasks/projects'); onSaved(); } catch (x) { setBusy(false); setErr(x.message); }
  };
  return (
    <DetailSheet app="hivetasks" title={isNew ? 'New project' : project.name} onClose={onClose}>
      <form className="tb-sheet" onSubmit={submit}>
        <label className="tsk-field">Name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required autoFocus /></label>
        <fieldset className="tb-swatches"><legend>Color</legend>
          {PROJECT_COLORS.map((c) => <button key={c} type="button" className={color === c ? 'on' : ''} style={{ '--c': c }} onClick={() => setColor(c)} aria-label={c} aria-pressed={color === c}>{color === c && <Check weight="bold" aria-hidden="true" />}</button>)}
        </fieldset>
        <fieldset className="tb-swatches is-icons"><legend>Icon</legend>
          {Object.entries(PROJECT_ICONS).map(([k, Icon]) => <button key={k} type="button" className={icon === k ? 'on' : ''} onClick={() => setIcon(k)} aria-label={k.replace('-', ' ')} aria-pressed={icon === k}><Icon weight="bold" aria-hidden="true" /></button>)}
        </fieldset>
        {isNew && (canShare
          ? <label className="tsk-check"><input type="checkbox" checked={shared} onChange={(e) => setShared(e.target.checked)} />Shared with the household</label>
          : <p className="tsk-hint">Join a household in Settings to share projects.</p>)}
        {err && <p className="tsk-err" role="alert">{err}</p>}
        <div className="tsk-formfoot">
          {!isNew && <button type="button" className="tsk-del" onClick={archive} disabled={busy}><Archive weight="bold" aria-hidden="true" />{project.archived ? 'Bring back' : 'Archive'}</button>}
          <span className="tsk-grow" />
          <button type="submit" className="hs-btn" disabled={busy || !name.trim()}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </DetailSheet>
  );
}

/* --------------------------------------------------------------- filters -- */

/** Project chips and the mine / household / everyone switch. */
export function Filters({ projects, project, onProject, who, onWho, onProjects }) {
  const list = projects.filter((p) => !p.archived);
  return (
    <div className="tb-filters">
      <div className="tb-chips" role="group" aria-label="Project">
        <button type="button" className={!project ? 'on' : ''} onClick={() => onProject(null)} aria-pressed={!project}>All</button>
        {list.map((p) => <button key={p.id} type="button" className={project === p.id ? 'on' : ''} style={{ '--c': p.color }} onClick={() => onProject(project === p.id ? null : p.id)} aria-pressed={project === p.id}><i aria-hidden="true" />{p.name}</button>)}
        <button type="button" className="tb-chip-plus" onClick={onProjects} aria-label="Edit projects"><Plus weight="bold" aria-hidden="true" /></button>
      </div>
      <div className="tb-who" role="group" aria-label="Whose">
        {[['mine', 'Mine'], ['household', 'Household'], ['everyone', 'Everyone']].map(([k, l]) => <button key={k} type="button" className={who === k ? 'on' : ''} onClick={() => onWho(k)} aria-pressed={who === k}>{l}</button>)}
      </div>
    </div>
  );
}

export { boardTasks, filterTasks };
