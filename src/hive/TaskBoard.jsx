import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AirplaneTilt, Archive, ArrowBendUpLeft, Barn, BookOpen, Briefcase, CaretRight, Check, CheckCircle, Circle, CircleHalf, CookingPot, Cow, Folder, Heart, House,
  HandGrabbing, Plus, ShoppingCart, Trash, Tray, Tree, UserSwitch, Wrench, X,
} from '@phosphor-icons/react';
import { callApi } from '@/data/api';
import { DetailSheet } from './shell';
import { swipeOf, backlogGroups, boardTasks, columnsOf, countBy, dueLabel, eventText, filterTasks, initials, ownerChange, ownerName, pullChange, statusLabel, statusOf, STATUSES } from './tasksModel';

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

const FACES = (t, me) => (t.pool ? (t.assignee_id ? faceColor(t.assignee_id) : null) : (t.mine ? faceColor(me) : faceColor(t.owner)));
const SWIPE_PX = 90;

/** A task as a card: tick, name, project, due and owner. Tap to open, swipe to move on, hold to drag (the dock appears). */
function TaskCard({ t, data, today, selecting, picked, ctl, draggable, onDragStart }) {
  const li = useRef(null);
  const g = useRef(null);
  const project = data.projects.find((p) => p.id === t.project_id);
  const st = statusOf(t);
  const done = st === 'done';
  const oc = FACES(t, data.me.id);
  const canGive = Boolean(data.me.householdId) || t.pool;
  const reset = () => {
    const el = li.current;
    if (!el) return;
    el.style.transition = 'transform 260ms var(--ease-out)'; el.style.transform = '';
    el.style.setProperty('--sw', '0'); delete el.dataset.sw;
  };
  const down = (e) => {
    if (selecting || e.button > 0 || e.target.closest('button.tsk-tick, button.tb-ownbtn, .tb-pull')) return;
    const el = li.current;
    g.current = { x: e.clientX, y: e.clientY, id: e.pointerId, mouse: e.pointerType === 'mouse', mode: null, t0: e.timeStamp };
    el.style.transition = 'none';
    g.current.timer = g.current.mouse ? null : setTimeout(() => { if (g.current && !g.current.mode) beginDrag(e.clientX, e.clientY); }, HOLD_MS - 220);
  };
  const beginDrag = (x, y) => {
    const el = li.current, s = g.current;
    if (!el || !s) return;
    s.mode = 'drag';
    try { el.setPointerCapture(s.id); } catch { /* the pointer is already gone */ }
    const r = el.getBoundingClientRect();
    const ghost = el.cloneNode(true);
    ghost.classList.add('tb-ghost');
    ghost.removeAttribute('data-id');
    ghost.style.width = `${Math.min(r.width, 360)}px`;
    ghost.style.left = `${r.left}px`; ghost.style.top = `${r.top}px`;
    el.closest('.tsk').appendChild(ghost);
    el.classList.add('is-lifted');
    s.ghost = ghost; s.ox = x - r.left; s.oy = y - r.top;
    navigator.vibrate?.(8);
    s.stop = (ev) => { if (ev.cancelable) ev.preventDefault(); };
    window.addEventListener('touchmove', s.stop, { passive: false }); // a held card drags, the page doesn't scroll
    ctl.dragStart(t);
  };
  const move = (e) => {
    const s = g.current;
    if (!s) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (s.mode === 'drag') {
      e.preventDefault();
      s.ghost.style.left = `${e.clientX - s.ox}px`; s.ghost.style.top = `${e.clientY - s.oy}px`;
      ctl.dragOver(e.clientX, e.clientY);
      return;
    }
    if (s.mode) {
      if (s.mode === 'swipe') {
        const el = li.current;
        el.style.transform = `translateX(${dx * 0.7}px)`;
        const sw = swipeOf(t, dx > 0 ? 'right' : 'left');
        if (sw) el.dataset.sw = dx > 0 ? 'right' : 'left'; else delete el.dataset.sw;
        el.dataset.swl = sw?.label || '';
        el.querySelector('.tb-swipe').textContent = sw?.label || '';
        el.style.setProperty('--sw', String(Math.min(1, Math.abs(dx) / SWIPE_PX)));
      }
      return;
    }
    if (Math.hypot(dx, dy) > 8) {
      clearTimeout(s.timer);
      if (s.mouse && draggable) { beginDrag(s.x, s.y); move(e); return; }
      if (Math.abs(dx) > Math.abs(dy) * 1.4) { s.mode = 'swipe'; try { li.current.setPointerCapture(s.id); } catch { /* the pointer is already gone */ } } else s.mode = 'scroll';
    }
  };
  const end = (e) => {
    const s = g.current;
    if (!s) return;
    clearTimeout(s.timer);
    g.current = null;
    const el = li.current;
    if (s.stop) window.removeEventListener('touchmove', s.stop);
    if (s.mode === 'drag') {
      s.ghost.remove(); el.classList.remove('is-lifted');
      ctl.dragEnd(t, e.clientX, e.clientY, e.type === 'pointerup');
      el.dataset.dragged = '1'; setTimeout(() => { if (el) delete el.dataset.dragged; }, 0);
    } else if (s.mode === 'swipe') {
      const dx = e.clientX - s.x;
      reset();
      if (e.type === 'pointerup' && Math.abs(dx) > SWIPE_PX) {
        const sw = swipeOf(t, dx > 0 ? 'right' : 'left');
        if (sw) { const r = el.getBoundingClientRect(); if (sw.change.status === 'done') ctl.burst(r.left + 40, r.top + r.height / 2); ctl.change([t], sw.change, sw.text); }
      }
      el.dataset.dragged = '1'; setTimeout(() => { if (el) delete el.dataset.dragged; }, 0);
    }
  };
  const click = (e) => {
    if (li.current?.dataset.dragged) { e.preventDefault(); return; }
    if (selecting) ctl.toggle(t); else ctl.open(t);
  };
  const tick = (e) => { const r = e.currentTarget.getBoundingClientRect(); if (!done) ctl.burst(r.left + r.width / 2, r.top + r.height / 2); ctl.tick(t); };
  return (
    <li ref={li} data-id={t.id} className={`tb-card${done ? ' is-done' : ''}${picked ? ' is-picked' : ''} is-${st}`} style={oc ? { '--oc': oc } : undefined}
      onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onContextMenu={(e) => e.preventDefault()}
      draggable={false} data-drag={draggable ? '1' : undefined} onDragStart={onDragStart}>
      <span className="tb-swipe" aria-hidden="true" />
      {selecting
        ? <span className={`tb-pick${picked ? ' on' : ''}`} aria-hidden="true">{picked && <Check weight="bold" />}</span>
        : <button type="button" className="tsk-tick" onClick={tick} aria-label={done ? `Mark “${t.title}” not done` : `Mark “${t.title}” done`} aria-pressed={done}>
          <span className="tb-ring">{done ? <CheckCircle weight="fill" aria-hidden="true" /> : st === 'doing' ? <CircleHalf weight="fill" aria-hidden="true" /> : <Circle weight="bold" aria-hidden="true" />}</span>
        </button>}
      <button type="button" className="tb-body" onClick={click} aria-pressed={selecting ? picked : undefined}>
        <span className="tsk-title">{t.title}</span>
        <span className="tsk-meta">
          <ProjectDot project={project} />
          {t.due && <b className={t.due < today && !done ? 'is-late' : ''}>{soft(dueLabel(t.due, today))}</b>}
        </span>
      </button>
      {!selecting && canGive
        ? <button type="button" className="tb-ownbtn" onClick={() => ctl.chooseOwner(t)} aria-label={`Owner: ${ownerName(t, data.me.id, data.members)}. Change`}><Face task={t} me={data.me.id} members={data.members} /></button>
        : <Face task={t} me={data.me.id} members={data.members} />}
    </li>
  );
}

/** The drop dock: while a card is dragged, every status and person is a big target. */
export function Dock({ data, task }) {
  if (!task) return null;
  const people = [{ key: 'o:me', label: 'Me', c: faceColor(data.me.id), i: initials(data.me.name || 'Me') }];
  if (data.me.householdId) {
    for (const m of data.members) if (m.id !== data.me.id) people.push({ key: `o:${m.id}`, label: m.name.split(' ')[0], c: faceColor(m.id), i: initials(m.name) });
  }
  return (
    <div className="tb-dock" role="group" aria-label="Drop the task on">
      {STATUSES.map(([k, label]) => <div key={k} className="tb-zone" data-drop={`s:${k}`}><span className={`tb-dot is-${k}`} aria-hidden="true" />{label}</div>)}
      {people.map((p) => <div key={p.key} className="tb-zone" data-drop={p.key}><span className="tb-face" style={{ '--sz': '26px', '--c': p.c }}>{p.i}</span>{p.label}</div>)}
      {data.me.householdId && <div className="tb-zone" data-drop="o:household"><span className="tb-face is-house" style={{ '--sz': '26px' }}><House weight="bold" aria-hidden="true" /></span>Household</div>}
    </div>
  );
}

/** A ring of finished work and the line above the board: what is free, who has what. */
export function Pulse({ data, tasks }) {
  const mine = tasks.filter((t) => statusOf(t) !== 'backlog');
  const doneN = mine.filter((t) => statusOf(t) === 'done').length;
  const free = tasks.filter((t) => statusOf(t) === 'backlog' && (!t.pool || !t.assignee_id)).length;
  const open = tasks.filter((t) => statusOf(t) !== 'done' && statusOf(t) !== 'backlog');
  const who = [];
  const mineOpen = open.filter((t) => t.mine).length;
  who.push(`You have ${mineOpen} open`);
  for (const m of data.members) if (m.id !== data.me.id) who.push(`${m.name.split(' ')[0]} has ${open.filter((t) => t.pool && t.assignee_id === m.id).length}`);
  const frac = mine.length ? doneN / mine.length : 0;
  return (
    <div className="tb-pulse">
      <div>
        <h2>{free ? `${free} up for grabs` : 'Nothing unclaimed'}</h2>
        <p>{who.join(', ')}.</p>
      </div>
      <div className="tb-meter" role="img" aria-label={`${doneN} of ${mine.length} finished`}>
        <svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="27" className="bg" /><circle cx="32" cy="32" r="27" className="fg" pathLength="100" style={{ strokeDashoffset: 100 - frac * 100 }} /></svg>
        <b>{doneN}/{mine.length}</b>
      </div>
    </div>
  );
}

/** Light motes that burst from a point when something is finished. */
export const Motes = forwardRef(function Motes(_, ref) {
  const cv = useRef(null);
  const parts = useRef([]);
  const raf = useRef(0);
  const run = () => {
    const c = cv.current;
    if (!c) return;
    const f = c.getContext('2d');
    let last = performance.now();
    const loop = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      f.clearRect(0, 0, c.width, c.height);
      parts.current = parts.current.filter((m) => (m.l -= dt * 1.1) > 0);
      for (const m of parts.current) { m.vy += 220 * dt; m.x += m.vx * dt; m.y += m.vy * dt; f.fillStyle = `rgba(${m.c},${Math.max(0, m.l)})`; f.beginPath(); f.arc(m.x, m.y, 2.4 * m.l + 0.6, 0, 6.3); f.fill(); }
      raf.current = parts.current.length ? requestAnimationFrame(loop) : 0;
    };
    if (!raf.current) raf.current = requestAnimationFrame(loop);
  };
  useEffect(() => {
    const fit = () => { if (cv.current) { cv.current.width = window.innerWidth; cv.current.height = window.innerHeight; } };
    fit(); window.addEventListener('resize', fit);
    return () => { window.removeEventListener('resize', fit); cancelAnimationFrame(raf.current); };
  }, []);
  useImperativeHandle(ref, () => ({
    burst(x, y) {
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
      const tone = getComputedStyle(cv.current).getPropertyValue('--mote').trim() || '60,140,90';
      for (let i = 0; i < 26; i++) { const a = Math.random() * 6.28, v = 40 + Math.random() * 130; parts.current.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 60, l: 1, c: Math.random() < 0.5 ? tone : '255,255,255' }); }
      run();
    },
  }));
  return <canvas ref={cv} className="tb-motes" aria-hidden="true" />;
});

/** Slide cards to where they now are (the list changed under them). */
function useFlip(ref, dep) {
  const rects = useRef(new Map());
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const next = new Map();
    root.querySelectorAll('[data-id]').forEach((el) => {
      const r = el.getBoundingClientRect();
      next.set(el.dataset.id, r);
      const o = rects.current.get(el.dataset.id);
      if (o && (Math.abs(o.left - r.left) > 1 || Math.abs(o.top - r.top) > 1) && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
        el.animate([{ transform: `translate(${o.left - r.left}px, ${o.top - r.top}px)` }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.22,1,.36,1)' });
      }
    });
    rects.current = next;
  }, [ref, dep]);
}

const SELECT_HINT = 'Tap tasks to pick them';

/** Board: one status at a time on a phone, four columns on a wide screen (drag a card to move it). */
export function Board({ data, tasks, today, wide, ctl }) {
  const [status, setStatus] = useState('doing');
  const root = useRef(null);
  const cols = useMemo(() => columnsOf(tasks), [tasks]);
  const counts = useMemo(() => countBy(tasks), [tasks]);
  useFlip(root, tasks);
  const cardProps = (t) => ({ t, data, today, selecting: ctl.selecting, picked: ctl.picked.has(t.id), ctl, draggable: wide && !ctl.selecting });
  const empty = (k) => <li className="tb-empty">{k === 'done' ? 'Nothing finished lately.' : k === 'backlog' ? 'Nothing waiting. Add to the backlog from the Backlog tab.' : 'Nothing here.'}</li>;

  if (wide) {
    return (
      <div className="tb-cols" ref={root}>
        {cols.map((c) => (
          <section key={c.key} className="tb-col" data-drop={`s:${c.key}`} aria-label={c.label}>
            <h3>{c.label}<span>{c.tasks.length}</span></h3>
            <ul>{c.tasks.length ? c.tasks.map((t) => <TaskCard key={t.id} {...cardProps(t)} />) : empty(c.key)}</ul>
          </section>
        ))}
      </div>
    );
  }
  const col = cols.find((c) => c.key === status);
  return (
    <div className="tb-phone" ref={root}>
      <div className="tb-tabs" role="tablist" aria-label="Status">
        {STATUSES.map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={status === k} className={status === k ? 'on' : ''} data-drop={`s:${k}`} onClick={() => setStatus(k)}>{label}<em>{counts[k]}</em></button>
        ))}
      </div>
      <ul className="tb-list hs-card" role="tabpanel">{col.tasks.length ? col.tasks.map((t) => <TaskCard key={t.id} {...cardProps(t)} />) : empty(col.key)}</ul>
      {!ctl.selecting && col.tasks.length > 0 && <p className="tsk-hint tb-hint">Tap the circle to finish. Swipe a task right to move it on, or press and hold to drag it.</p>}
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
                <li key={t.id} data-id={t.id} className="tb-card tb-brow">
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
