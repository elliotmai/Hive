import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowBendUpLeft, ArrowClockwise, ArrowLeft, ArrowUp, Check, CheckCircle, CheckSquare, Circle, FolderSimple, HandGrabbing, Kanban, PencilSimple, Plus, Stack, Tray, Trash, UsersThree, Warning, X } from '@phosphor-icons/react';
import '@/styles/tasks.css';
import { callApi } from '@/data/api';
import { AppShell, DetailSheet, ShellButton, useListView, wantsAssistant } from './shell';
import { linkGoogle, loginToOffer } from './googleLink';
import { colorOf } from './calendarModel';
import { boardTasks, deckOf, projectOptions, withProjects, dropChange, dueLabel, dueText, filterTasks, groupTasks, listTasks, nextDay, ownerChange, parseTaskBatch, statusLabel, statusOf, todayKey } from './tasksModel';
import { Backlog, Board, BulkBar, Chooser, Dock, Filters, Motes, ProjectsSheet, Pulse, TaskSheet, applyLocal, ownerOptions, revertOf, send } from './TaskBoard';
import { useSmartAdd } from './useSmartAdd';

/**
 * Tasks: Hive's own list, in the redesign shell (docs/redesign-shell.md).
 *
 * The picture is a deck: one card at a time, most urgent first. Swipe right
 * for Done, left for Later (skip it this pass), up for Tomorrow; the three
 * buttons under the deck do the same, and so do the arrow keys. Every one can
 * be undone. Turn a card over to change it. The list (every task, grouped by
 * when it's due) is one tap away, and on a wide screen it sits beside the deck.
 *
 * A task can live on one of the Google accounts you linked in Settings (kept
 * in step with Google Tasks both ways), or stay in Hive. Type a line in the
 * bar at the bottom to add one ("buy hay tomorrow"); the + opens the full add
 * sheet with a preview and where it lives. Another person's shared tasks are
 * for looking (netlify/functions/tasks.mjs).
 *
 * The whole view sits in [data-private] (Hive.jsx), so usage tracking never
 * names what's tapped here.
 */
const store = {
  get: (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage may be blocked */ } },
};
const HOUSEHOLD_KEY = 'hive.tasks.household';
const VIEW_KEY = 'hive.tasks.view';
const CACHE_KEY = 'hive.tasks.cache';
const WHERE_KEY = 'hive.tasks.where';
const WIDE_PX = 960; // deck and list side by side from here (the app's own width, so a laptop split pane counts)
const UNDO_MS = 7000;
const FLING_MS = 200;

const cacheRead = () => { try { return JSON.parse(store.get(CACHE_KEY, 'null')); } catch { return null; } };
const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const acctName = (t) => (t.pool ? (t.mine ? 'Household' : t.owner) : t.account ? (t.mine ? t.account.split('@')[0] : t.owner) : t.mine ? (t.shared ? 'Hive · household' : 'Hive') : t.owner);
const soft = (l) => (/^(Today|Tomorrow|Yesterday)$/.test(l) ? l.toLowerCase() : l);
const Spin = (p) => <ArrowClockwise {...p} className="tsk-spin" />;

/** Claude's reading of typed tasks, or our own rules when Claude can't be reached. */
async function readTyped(text, projects = []) {
  const r = await callApi('/api/smart-add', { method: 'POST', body: { kind: 'tasks', text, today: todayKey(), projects: projectOptions(projects) } }).catch(() => null);
  return withProjects(r?.ok && Array.isArray(r.data?.items) && r.data.items.length ? r.data.items : parseTaskBatch(text, new Date()), projects);
}

export function Tasks({ onHome, signedIn, loginEmail = '' }) {
  const [household, setHousehold] = useState(() => store.get(HOUSEHOLD_KEY, '1') !== '0');
  const [state, setState] = useState(() => { const c = cacheRead(); return c ? { loading: true, stale: true, ...c } : { loading: true }; });
  const [where, setWhere] = useState(() => store.get(WHERE_KEY, 'auto'));
  const [adding, setAdding] = useState(null); // the add sheet, with any text carried in
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState(null);
  const [undo, setUndo] = useState(null); // the toast: { text, run? } (run makes it an Undo)
  const [linked, setLinked] = useState(null);
  const [showDone, setShowDone] = useState(false);
  const [handled, setHandled] = useState(() => new Set()); // cards dealt with this pass
  const [pass, setPass] = useState({ done: 0, tomorrow: 0, later: 0 });
  const [flipped, setFlipped] = useState(null); // id of the card turned over to edit
  const [wide, setWide] = useState(false);
  const [view, setView] = useState(() => (['deck', 'board', 'backlog'].includes(store.get(VIEW_KEY, 'board')) ? store.get(VIEW_KEY, 'board') : 'board'));
  const [project, setProject] = useState(null); // board and backlog: one project, or all
  const [who, setWho] = useState('everyone');
  const [sheet, setSheet] = useState(null); // the task sheet's task
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [picked, setPicked] = useState(null); // a Set of ids while picking several, else null
  const [sure, setSure] = useState(false);
  const [dragging, setDragging] = useState(null); // the task being dragged (the dock shows)
  const [ownerFor, setOwnerFor] = useState(null); // the task whose owner is being chosen
  const motes = useRef(null);
  const seen = useRef(null);
  const list = useListView('hivetasks');
  const root = useRef(null);
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);

  useLayoutEffect(() => {
    const el = root.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(([e]) => setWide(e.contentRect.width >= WIDE_PX));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const load = useCallback(async (sync = true) => {
    const r = await callApi(`/api/tasks?board=1&${sync ? 'sync=1&' : ''}${household ? 'household=1' : ''}`);
    if (!live.current) return;
    if (r.ok) {
      setState({ loading: false, ...r.data });
      store.set(CACHE_KEY, JSON.stringify({ tasks: r.data.tasks, accounts: r.data.accounts, problems: r.data.problems, projects: r.data.projects, members: r.data.members, me: r.data.me }));
    } else setState((s) => ({ ...s, loading: false, error: r.data?.error || 'Tasks couldn’t load. Try again.' }));
  }, [household]);
  // Show what Hive has right away; trade with Google in a second, slower pass.
  useEffect(() => { if (signedIn) load(false).then(() => load(true)); }, [signedIn, load]);
  useEffect(() => {
    if (!signedIn) return;
    callApi('/api/google/accounts').then((r) => { if (live.current && r.ok) setLinked(r.data.accounts || []); });
  }, [signedIn]);
  useEffect(() => {
    if (!undo) return undefined;
    const id = setTimeout(() => setUndo(null), UNDO_MS);
    return () => clearTimeout(id);
  }, [undo]);

  // Keep in step with the household: look again every 30 seconds, and say when someone else moves a task.
  useEffect(() => {
    if (!signedIn || !household) return undefined;
    const id = setInterval(() => { if (!document.hidden) load(false); }, 30000);
    return () => clearInterval(id);
  }, [signedIn, household, load]);
  useEffect(() => {
    const now = new Map((state.tasks || []).map((t) => [t.id, t]));
    const before = seen.current;
    seen.current = now;
    if (!before || state.stale) return;
    for (const [id, t] of now) {
      const o = before.get(id);
      if (!o || o.mine || t.mine || !t.pool) continue;
      const who = (t.owner || '').split(' ')[0] || 'Someone';
      if (statusOf(o) !== 'done' && statusOf(t) === 'done') { setUndo({ text: `${who} finished: ${t.title}` }); return; }
      if (statusOf(o) === 'backlog' && statusOf(t) !== 'backlog') { setUndo({ text: `${who} took: ${t.title}` }); return; }
    }
  }, [state.tasks, state.stale]);

  const today = todayKey();
  const tasks = useMemo(() => state.tasks || [], [state.tasks]);
  const listed = useMemo(() => listTasks(tasks, household), [tasks, household]);
  const groups = useMemo(() => groupTasks(listed, today), [listed, today]);
  const deck = useMemo(() => deckOf(tasks, today, handled), [tasks, today, handled]);
  const data = useMemo(() => ({ projects: state.projects || [], members: state.members || [], me: state.me || { id: '', name: '', householdId: null } }), [state.projects, state.members, state.me]);
  const shown = useMemo(() => filterTasks(boardTasks(tasks), { project, who }), [tasks, project, who]);
  const counts = useMemo(() => { const c = {}; for (const t of boardTasks(tasks)) if (statusOf(t) !== 'done' && t.project_id) c[t.project_id] = (c[t.project_id] || 0) + 1; return c; }, [tasks]);
  const pullable = useMemo(() => tasks.filter((t) => t.pool && !t.assignee_id && statusOf(t) === 'backlog').slice(0, 3), [tasks]);
  const accounts = (state.accounts || []).filter((a) => a.status === 'ok');
  // Unless you chose Hive only, a new task goes to your first linked account, so it reaches Google.
  const whereId = where === 'hive' ? '' : accounts.some((a) => a.id === where) ? where : (accounts[0]?.id || '');
  const offer = linked ? loginToOffer(linked, loginEmail) : '';

  const flip = () => setHousehold((v) => { store.set(HOUSEHOLD_KEY, v ? '0' : '1'); return !v; });
  const pick = (v) => { setWhere(v); store.set(WHERE_KEY, v); };
  const patchLocal = (id, patch) => setState((s) => ({ ...s, tasks: (s.tasks || []).map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
  const mark = (id, on) => setHandled((h) => { const n = new Set(h); if (on) n.add(id); else n.delete(id); return n; });
  const count = (k, d) => setPass((p) => ({ ...p, [k]: Math.max(0, p[k] + d) }));
  const save = async (body, revert) => {
    const r = await callApi('/api/tasks', { method: 'PATCH', body });
    if (!live.current) return false;
    if (!r.ok) { revert(); setNote({ text: r.data?.error || 'Couldn’t save that. Try again.', bad: true }); return false; }
    return true;
  };

  /** Add a list of read tasks; one request, one Google sync. Returns the new ids, or null. */
  const addList = async (items, accountId) => {
    const extra = extraFor();
    const shared = Boolean(extra.owner) || Boolean(data.projects.find((p) => p.id === extra.project_id)?.household_id);
    const r = await callApi('/api/tasks', { method: 'POST', body: { items: items.map((t) => ({ title: t.title, due: t.due, ...(t.project_id ? { project_id: t.project_id } : {}), ...extra })), accountId: shared ? undefined : (accountId || undefined), autosort: !extra.project_id } });
    if (!live.current) return null;
    if (!r.ok) { setNote({ text: r.data?.error || 'Couldn’t add that. Try again.', bad: true }); return null; }
    load(false);
    // Sorting into projects finishes just after the save; look again once it has.
    if (items.some((t) => !t.project_id) && !extra.project_id) setTimeout(() => { if (live.current) load(false); }, 3500);
    return r.data?.ids || [];
  };
  const added = (items, ids) => {
    if (!ids?.length) return;
    const one = items.length === 1 ? items[0] : null;
    setUndo({
      text: one ? `Added “${one.title}”${one.due ? `, due ${soft(dueLabel(one.due, todayKey()))}` : ''}` : `Added ${items.length} tasks`,
      run: async () => {
        for (const id of ids) await callApi('/api/tasks', { method: 'DELETE', body: { id } });
        if (live.current) load(false);
      },
    });
  };
  // The Ask bar adds straight away (Undo takes it back); the + sheet previews first.
  const quickAdd = async (text) => {
    if (wantsAssistant(text)) return false; // a question or a change: Ask Hive answers it
    setAsking(true);
    const items = await readTyped(text, data.projects);
    if (!live.current) return;
    setAsking(false);
    if (!items.length) { setAdding({ text }); return; }
    const ids = await addList(items, whereId);
    if (ids) added(items, ids); else setAdding({ text });
  };

  // What a task added from the board or backlog starts with: the project you are looking at, and "backlog" there.
  const extraFor = () => {
    if (view === 'deck') return {};
    const proj = data.projects.find((p) => p.id === project);
    return {
      ...(proj ? { project_id: proj.id } : {}),
      ...(view === 'backlog' ? { status: 'backlog', ...(proj?.household_id ? { owner: 'household' } : {}) } : {}),
    };
  };

  /* Changing tasks from the board: show it now, tell the server, undo on request. */
  const setTasks = (fn) => setState((s) => ({ ...s, tasks: fn(s.tasks || []) }));
  const apply = async (ts, change, text, { undo: allowUndo = true } = {}) => {
    const ids = new Set(ts.map((t) => t.id));
    const before = new Map(ts.map((t) => [t.id, t]));
    setTasks((all) => all.map((t) => (ids.has(t.id) ? applyLocal(t, change, data.me.id, data.members) : t)));
    let out;
    try {
      out = await send('PATCH', ts.length === 1 ? { id: ts[0].id, ...change } : { ids: ts.map((t) => t.id), ...change });
    } catch (e) {
      if (live.current) setTasks((all) => all.map((t) => before.get(t.id) || t));
      throw e;
    }
    if (!live.current) return;
    const copied = out.id ? out.id !== ts[0].id : (out.ids || []).some((id, i) => id !== ts[i]?.id);
    const back = ts.map((t) => [t.id, revertOf(t, change)]).filter(([, b]) => Object.keys(b).length);
    setUndo({
      text,
      run: allowUndo && !copied && back.length ? async () => {
        setTasks((all) => all.map((t) => (before.has(t.id) ? before.get(t.id) : t)));
        try { for (const [id, b] of back) await send('PATCH', { id, ...b }); } catch (e) { setNote({ text: e.message, bad: true }); }
        load(false);
      } : undefined,
    });
    load(false);
  };
  const change = (ts, c, text) => apply(ts, c, text).catch((e) => setNote({ text: e.message, bad: true }));
  const stopPicking = () => { setPicked(null); setSure(false); };
  const remove = async (ts) => {
    const ids = ts.map((t) => t.id);
    setTasks((all) => all.filter((t) => !ids.includes(t.id)));
    stopPicking();
    try { await send('DELETE', ts.length === 1 ? { id: ids[0] } : { ids }); } catch (e) { setNote({ text: e.message, bad: true }); load(false); return; }
    setUndo({
      text: ts.length === 1 ? `Deleted: ${ts[0].title}` : `Deleted ${ts.length} tasks`,
      run: async () => {
        for (const t of ts) {
          try { await send('PATCH', { id: t.id, restore: true }); } catch {
            // It left Google or the trash: make it again.
            await send('POST', { title: t.title, notes: t.notes, due: t.due, status: statusOf(t), accountId: t.account_id || undefined }).catch(() => {});
          }
        }
        load(false);
      },
    });
  };
  const ctl = {
    selecting: Boolean(picked), picked: picked || new Set(), sure, setSure, stop: stopPicking,
    pickedTasks: tasks.filter((t) => picked?.has(t.id)),
    open: setSheet, change, apply, remove,
    tick: (t) => change([t], { done: statusOf(t) !== 'done' }, statusOf(t) === 'done' ? `Not done: ${t.title}` : `Done: ${t.title}`),
    burst: (x, y) => motes.current?.burst(x, y),
    chooseOwner: setOwnerFor,
    dragStart: (t) => setDragging(t),
    dragOver: (x, y) => {
      document.querySelectorAll('.tsk .is-drop').forEach((e) => e.classList.remove('is-drop'));
      const z = document.elementsFromPoint(x, y).find((e) => e.closest?.('[data-drop]'))?.closest('[data-drop]');
      if (z) z.classList.add('is-drop');
    },
    dragEnd: (t, x, y, ok) => {
      const z = ok ? document.elementsFromPoint(x, y).find((e) => e.closest?.('[data-drop]'))?.closest('[data-drop]') : null;
      document.querySelectorAll('.tsk .is-drop').forEach((e) => e.classList.remove('is-drop'));
      setDragging(null);
      const zone = z?.dataset.drop;
      const c = zone ? dropChange(t, zone) : null;
      if (!c) return;
      if (c.status === 'done') motes.current?.burst(x, y);
      change([t], c, `${zone.startsWith('s:') ? statusLabel(c.status) : zone === 'o:backlog' ? 'Backlog' : zone === 'o:household' ? 'Household' : (zone === 'o:me' ? 'You' : data.members.find((m) => m.id === zone.slice(2))?.name || 'Them')}: ${t.title}`);
    },
    toggle: (t) => setPicked((p) => { const n = new Set(p); if (n.has(t.id)) n.delete(t.id); else n.add(t.id); return n; }),
  };
  const pickView = (v) => { setView(v); store.set(VIEW_KEY, v); stopPicking(); };

  // The three deck moves, each with its undo.
  const done = async (t) => {
    mark(t.id, true); count('done', 1);
    patchLocal(t.id, { done: true, done_at: new Date().toISOString() });
    setUndo({ text: `Done: ${t.title}`, run: async () => { mark(t.id, false); count('done', -1); patchLocal(t.id, { done: false, done_at: null }); await save({ id: t.id, done: false }, () => {}); } });
    await save({ id: t.id, done: true }, () => { mark(t.id, false); count('done', -1); patchLocal(t.id, { done: false, done_at: null }); });
  };
  const tomorrow = async (t) => {
    const was = t.due || null;
    const to = nextDay(today);
    mark(t.id, true); count('tomorrow', 1);
    patchLocal(t.id, { due: to });
    setUndo({ text: `Moved to tomorrow: ${t.title}`, run: async () => { mark(t.id, false); count('tomorrow', -1); patchLocal(t.id, { due: was }); await save({ id: t.id, due: was }, () => {}); } });
    if (was !== to) await save({ id: t.id, due: to }, () => { mark(t.id, false); count('tomorrow', -1); patchLocal(t.id, { due: was }); });
  };
  const later = (t) => {
    mark(t.id, true); count('later', 1);
    setUndo({ text: `Put off: ${t.title}`, run: () => { mark(t.id, false); count('later', -1); } });
  };
  const again = () => { setHandled(new Set()); setPass({ done: 0, tomorrow: 0, later: 0 }); setUndo(null); };

  // In the list: the circle ticks or unticks.
  const tick = async (t) => {
    if (!t.mine && !t.pool) return;
    const d = !t.done;
    patchLocal(t.id, { done: d, done_at: d ? new Date().toISOString() : null });
    await save({ id: t.id, done: d }, () => patchLocal(t.id, { done: !d }));
  };
  const startLink = async (hint) => {
    const r = await linkGoogle(hint);
    if (!r.ok && live.current) setNote({ text: r.error, bad: true });
  };
  const edited = (text) => { setFlipped(null); setUndo({ text }); load(false); };

  const showDeck = signedIn && (wide || !list.on);
  const showList = signedIn && (wide || list.on);
  const empty = signedIn && view === 'deck' && !state.loading && !state.error && !tasks.length;

  return (
    <div className={`tsk${picked ? ' is-picking' : ''}`} ref={root}>
      <AppShell app="hivetasks" onHome={onHome}
        list={signedIn && !wide && view === 'deck' ? { ...list, objectLabel: 'Deck' } : undefined}
        actions={signedIn && <>
          {view !== 'deck' && <ShellButton icon={CheckSquare} label={picked ? 'Stop picking' : 'Pick several tasks'} pressed={Boolean(picked)} onClick={() => (picked ? stopPicking() : setPicked(new Set()))} />}
          {view !== 'deck' && <ShellButton icon={FolderSimple} label="Projects" onClick={() => setProjectsOpen(true)} />}
          <ShellButton icon={state.loading ? Spin : ArrowClockwise} label="Refresh" onClick={() => load(true)} />
          <ShellButton icon={UsersThree} label={household ? 'Showing household tasks' : 'Show household tasks'} pressed={household} onClick={flip} />
        </>}
        ask={signedIn && !picked ? { placeholder: view === 'backlog' ? 'Add to the backlog: order hay' : 'Add a task: buy hay tomorrow', onAsk: quickAdd, busy: asking, assist: true, onChanged: () => load(false) } : false}
        fab={signedIn && !picked ? { icon: Plus, label: 'Add tasks', onClick: () => setAdding({ text: '' }) } : undefined}>
        <div className={`tsk-body${wide ? ' is-wide' : ''}`}>
          {!signedIn && <div className="tsk-empty"><h2>Sign in to Hive to see your tasks</h2><p>Tasks follow you, so Hive needs to know it’s you.</p></div>}
          {signedIn && (offer || note || state.problems?.length > 0) && (
            <div className="tsk-notes">
              {offer && (
                <div className="tsk-note is-ok" role="status">
                  <span>Keep tasks in sync with <b>{offer}</b>, the account you sign in to Hive with?</span>
                  <button type="button" onClick={() => startLink(offer)}>Link it</button>
                </div>
              )}
              {note && (
                <div className={`tsk-note${note.bad ? '' : ' is-ok'}`} role="status">
                  {note.bad && <Warning weight="bold" aria-hidden="true" />}<span>{note.text}</span>
                  <button type="button" onClick={() => setNote(null)} aria-label="Dismiss"><X weight="bold" aria-hidden="true" /></button>
                </div>
              )}
              {(state.problems || []).map((p) => (
                <div className="tsk-note" role="status" key={p.account}><Warning weight="bold" aria-hidden="true" /><span>{p.account}. {p.error}</span></div>
              ))}
            </div>
          )}
          {signedIn && (
            <div className="tb-views" role="tablist" aria-label="View">
              {[['deck', 'Deck', Stack], ['board', 'Board', Kanban], ['backlog', 'Backlog', Tray]].map(([k, label, Icon]) => (
                <button key={k} type="button" role="tab" aria-selected={view === k} className={view === k ? 'on' : ''} onClick={() => pickView(k)}><Icon weight="bold" aria-hidden="true" />{label}</button>
              ))}
            </div>
          )}
          {signedIn && view !== 'deck' && (
            <>
              <Pulse data={data} tasks={shown} />
              <Filters projects={data.projects} project={project} onProject={setProject} who={who} onWho={setWho} onProjects={() => setProjectsOpen(true)} />
              {state.loading && !tasks.length
                ? <p className="tsk-quiet">Loading…</p>
                : view === 'board'
                  ? <Board data={data} tasks={shown} today={today} wide={wide} ctl={ctl} />
                  : <Backlog data={data} tasks={shown} today={today} ctl={ctl} />}
            </>
          )}
          {signedIn && state.error && !tasks.length && <div className="tsk-empty"><h2>Tasks couldn’t load</h2><p>{state.error}</p><button type="button" className="hs-btn" onClick={() => load(true)}>Try again</button></div>}
          {empty && (
            <div className="tsk-empty">
              <h2>Nothing to do</h2>
              <p>Type a task in the bar below. Link a Google account and your Google Tasks show up here too, and anything you add can go back to Google.</p>
              {!accounts.length && <button type="button" className="hs-btn" onClick={() => startLink(offer || undefined)}>{loginEmail ? `Link ${offer || loginEmail}` : 'Link a Google account'}</button>}
            </div>
          )}
          {view === 'deck' && !empty && !(state.error && !tasks.length) && (
            <div className="tsk-panes">
              {showDeck && (
                <Deck deck={deck} today={today} loading={state.loading && !tasks.length} pass={pass} flipped={flipped}
                  keys={!sheet && !adding && !projectsOpen && !picked} onDone={done} onLater={later} onTomorrow={tomorrow} onFlip={setFlipped}
                  onAgain={again} onList={wide ? null : () => list.set(true)} pullable={pullable} onPull={(t) => change([t], { owner: 'me', status: 'todo' }, `Pulled: ${t.title}`)} onBoard={() => pickView('backlog')}
                  back={(t) => <TaskEditor task={t} onCancel={() => setFlipped(null)} onDone={edited} compact />} />
              )}
              {showList && (
                <TaskList groups={groups} today={today} loading={state.loading && !tasks.length} showDone={showDone}
                  onShowDone={() => setShowDone((v) => !v)} onTick={tick} onOpen={setSheet} />
              )}
            </div>
          )}
        </div>
      </AppShell>

      {undo && (
        <div className="tsk-toast" role="status">
          <span>{undo.text}</span>
          {undo.run && <button type="button" onClick={() => { const u = undo; setUndo(null); u.run(); }}><ArrowBendUpLeft weight="bold" aria-hidden="true" />Undo</button>}
        </div>
      )}
      {picked && <BulkBar data={data} ctl={ctl} />}
      <Motes ref={motes} />
      <Dock data={data} task={dragging} />
      {ownerFor && <Chooser title="Who does this?" status={ownerFor.title} options={ownerOptions(data, { current: ownerFor.pool ? (ownerFor.assignee_id ? (ownerFor.assignee_id === data.me.id ? 'me' : ownerFor.assignee_id) : (statusOf(ownerFor) === 'backlog' ? 'backlog' : 'household')) : 'me' })} onClose={() => setOwnerFor(null)}
        onPick={(k) => { const t = ownerFor; const c = ownerChange(t, k); if (statusOf(t) === 'backlog' && k !== 'backlog' && k !== 'household') c.status = 'todo'; change([t], c, `${k === 'me' ? 'You' : k === 'household' ? 'Household' : k === 'backlog' ? 'Backlog' : data.members.find((m) => m.id === k)?.name || 'Them'}: ${t.title}`); }} />}
      {sheet && <TaskSheet task={sheet} data={data} today={today} ctl={ctl} onClose={() => setSheet(null)} />}
      {projectsOpen && <ProjectsSheet data={data} counts={counts} reload={() => load(false)} setUndo={setUndo} onClose={() => setProjectsOpen(false)} />}
      {adding && (
        <DetailSheet app="hivetasks" title="Add tasks" status="One task, or a few: “today: gas, CVS”" onClose={() => setAdding(null)}>
          <AddForm initial={adding.text} projects={data.projects} accounts={accounts} whereId={whereId} onWhere={pick}
            onAdd={async (items) => { const ids = await addList(items, whereId); if (ids) { setAdding(null); added(items, ids); } return !!ids; }} />
        </DetailSheet>
      )}
    </div>
  );
}

/**
 * The deck. The top card follows your finger; let go far enough right, left or
 * up and it flies off that way. The buttons below fling it the same way.
 */
function Deck({ deck, today, loading, pass, flipped, keys, onDone, onLater, onTomorrow, onFlip, onAgain, onList, back, pullable = [], onPull, onBoard }) {
  const top = deck.cards[0];
  const card = useRef(null);
  const drag = useRef(null);
  const busy = useRef(false);
  const isFlipped = top && flipped === top.id;

  useEffect(() => { busy.current = false; }, [top?.id]);

  const go = useCallback((dir) => {
    const el = card.current;
    if (!top || busy.current) return;
    busy.current = true;
    const act = () => (dir === 'done' ? onDone(top) : dir === 'later' ? onLater(top) : onTomorrow(top));
    if (!el || reduced()) { act(); return; }
    const w = Math.max(window.innerWidth, 600);
    el.style.transition = `transform ${FLING_MS}ms var(--ease-out), opacity ${FLING_MS}ms linear`;
    el.style.transform = dir === 'done' ? `translate(${w}px, 30px) rotate(16deg)` : dir === 'later' ? `translate(${-w}px, 30px) rotate(-16deg)` : `translate(0, ${-window.innerHeight}px)`;
    el.dataset.dir = dir;
    el.style.setProperty('--p', '1');
    setTimeout(act, FLING_MS - 20);
  }, [top, onDone, onLater, onTomorrow]);

  // Arrow keys do the same (not while typing, editing or a sheet is open).
  useEffect(() => {
    if (!keys || isFlipped) return undefined;
    const onKey = (e) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.target.closest?.('input, textarea, select, [contenteditable="true"], .hs-sheet-layer')) return;
      const dir = { ArrowRight: 'done', ArrowLeft: 'later', ArrowUp: 'tomorrow' }[e.key];
      if (dir) { e.preventDefault(); go(dir); } else if (e.key === 'e' && top) { e.preventDefault(); onFlip(top.id); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [keys, isFlipped, go, top, onFlip]);

  const down = (e) => {
    if (isFlipped || busy.current || e.button > 0 || e.target.closest('button, a, input, textarea, select')) return;
    drag.current = { x: e.clientX, y: e.clientY, t: e.timeStamp, moved: false };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    e.currentTarget.style.transition = 'none';
  };
  const move = (e) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x, dy = Math.min(0, e.clientY - d.y) + Math.max(0, e.clientY - d.y) * 0.25; // down only gives a little
    if (Math.abs(dx) + Math.abs(dy) > 6) d.moved = true;
    const el = e.currentTarget;
    el.style.transform = `translate(${dx}px, ${dy}px) rotate(${dx / 18}deg)`;
    const up = -dy > Math.abs(dx);
    el.dataset.dir = up && dy < -12 ? 'tomorrow' : dx > 12 ? 'done' : dx < -12 ? 'later' : '';
    el.style.setProperty('--p', String(Math.min(1, (up ? -dy : Math.abs(dx)) / 100)));
  };
  const up = (e) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    const v = Math.abs(dx) / Math.max(1, e.timeStamp - d.t);
    const el = e.currentTarget;
    if (-dy > 90 && -dy > Math.abs(dx)) { go('tomorrow'); return; }
    if (dx > 100 || (dx > 40 && v > 0.6)) { go('done'); return; }
    if (dx < -100 || (dx < -40 && v > 0.6)) { go('later'); return; }
    el.style.transition = 'transform 240ms var(--ease-out)';
    el.style.transform = '';
    el.dataset.dir = '';
    el.style.setProperty('--p', '0');
    if (!d.moved && e.type === 'pointerup') onFlip(top.id); // a tap turns the card over
  };

  if (loading) return <section className="tsk-deckwrap" aria-label="Task deck" aria-busy="true"><div className="tsk-deck"><div className="tsk-card is-skel" /></div></section>;

  if (!top) {
    const did = pass.done + pass.tomorrow + pass.later;
    return (
      <section className="tsk-deckwrap" aria-label="Task deck">
        <div className="tsk-clear">
          <CheckCircle weight="duotone" aria-hidden="true" />
          <h2>{did ? 'That’s everything for now' : 'Nothing due this week'}</h2>
          {did > 0 && (
            <p className="tsk-tally">
              {[pass.done && `${pass.done} done`, pass.tomorrow && `${pass.tomorrow} moved to tomorrow`, pass.later && `${pass.later} put off`].filter(Boolean).join(', ')}.
            </p>
          )}
          {deck.farOff > 0 && <p>{deck.farOff === 1 ? '1 more task is due after next week. It’s in the list.' : `${deck.farOff} more tasks are due after next week. They’re in the list.`}</p>}
          {pullable.length > 0 && (
            <div className="tb-pullbox">
              <b>Pull something?</b>
              <small>Household tasks nobody has taken yet</small>
              {pullable.map((t) => <div key={t.id} className="tb-pullrow"><span>{t.title}</span><button type="button" onClick={() => onPull(t)}><HandGrabbing weight="bold" aria-hidden="true" />Take</button></div>)}
              <button type="button" className="tsk-chipbtn" onClick={onBoard}>See the whole backlog</button>
            </div>
          )}
          <div className="tsk-clear-actions">
            {pass.later > 0 && <button type="button" className="hs-btn" onClick={onAgain}>Go through again</button>}
            {onList && <button type="button" className={`hs-btn${pass.later ? ' quiet' : ''}`} onClick={onList}>Show the list</button>}
          </div>
        </div>
      </section>
    );
  }

  const behind = deck.cards.slice(1, 3);
  return (
    <section className="tsk-deckwrap" aria-label="Task deck">
      <p className="tsk-count" aria-live="polite"><b>{deck.at}</b> of {deck.of}<span className="hs-sr">: {top.title}</span></p>
      <div className="tsk-deck">
        {behind.map((t, i) => <div key={t.id} className={`tsk-card is-behind d${i + 1}`} aria-hidden="true" />).reverse()}
        <article key={top.id} ref={card} className={`tsk-card is-top${isFlipped ? ' is-flipped' : ''}`}
          style={top.account ? { '--ev': colorOf(top.color) } : undefined}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
          aria-label={top.title}>
          <div className="tsk-card-in">
            <div className="tsk-face" inert={isFlipped ? '' : undefined}>
              <span className="tsk-stamp is-done" aria-hidden="true"><Check weight="bold" />Done</span>
              <span className="tsk-stamp is-later" aria-hidden="true"><ArrowLeft weight="bold" />Later</span>
              <span className="tsk-stamp is-tomorrow" aria-hidden="true"><ArrowUp weight="bold" />Tomorrow</span>
              <p className="tsk-kicker">
                <span className="tsk-acct">{top.account && <i aria-hidden="true" />}{acctName(top)}</span>
                <span aria-hidden="true">·</span>
                <b className={top.due && top.due < today ? 'is-late' : ''}>{top.due ? (top.due === today ? 'Due today' : dueLabel(top.due, today)) : 'No date'}</b>
              </p>
              <h2 className="tsk-card-title">{top.title}</h2>
              {top.notes && <p className="tsk-card-notes">{top.notes}</p>}
              <div className="tsk-card-foot">
                {top.pending && top.account && <span className="tsk-sync">Syncing</span>}
                <button type="button" className="tsk-chipbtn" onClick={() => onFlip(top.id)}><PencilSimple weight="bold" aria-hidden="true" />Edit</button>
              </div>
            </div>
            <div className="tsk-face is-back" inert={isFlipped ? undefined : ''}>
              {isFlipped && back(top)}
            </div>
          </div>
        </article>
      </div>
      <div className="tsk-moves" role="group" aria-label="This task">
        <button type="button" onClick={() => go('later')} disabled={isFlipped} title="Later (Left arrow)"><ArrowLeft weight="bold" aria-hidden="true" />Later</button>
        <button type="button" onClick={() => go('tomorrow')} disabled={isFlipped} title="Tomorrow (Up arrow)"><ArrowUp weight="bold" aria-hidden="true" />Tomorrow</button>
        <button type="button" className="is-done" onClick={() => go('done')} disabled={isFlipped} title="Done (Right arrow)"><Check weight="bold" aria-hidden="true" />Done</button>
      </div>
      <p className="tsk-how">Swipe right for done, left for later, up for tomorrow. Tap a card to edit it.</p>
    </section>
  );
}

/** Every task, grouped by when it's due. The circle ticks; the words open the task. */
function TaskList({ groups, today, loading, showDone, onShowDone, onTick, onOpen }) {
  if (loading) return <section className="tsk-list" aria-busy="true"><p className="tsk-quiet">Loading…</p></section>;
  return (
    <section className="tsk-list" aria-label="All tasks">
      {groups.map((g) => (
        <section key={g.key} className={`tsk-group is-${g.key}`}>
          {g.key === 'done'
            ? <h2><button type="button" onClick={onShowDone} aria-expanded={showDone}>{g.label}<span>{g.tasks.length}</span></button></h2>
            : <h2>{g.label}<span>{g.tasks.length}</span></h2>}
          {(g.key !== 'done' || showDone) && (
            <ul className="hs-card">
              {g.tasks.map((t) => (
                <li key={t.id} className={`${t.done ? 'is-done' : ''}${t.mine || t.pool ? '' : ' is-theirs'}`} style={t.account ? { '--ev': colorOf(t.color) } : undefined}>
                  <button type="button" className="tsk-tick" onClick={() => onTick(t)} disabled={!t.mine && !t.pool} aria-label={t.done ? `Mark “${t.title}” not done` : `Mark “${t.title}” done`} aria-pressed={t.done}>
                    {t.done ? <CheckCircle weight="fill" aria-hidden="true" /> : <Circle weight="bold" aria-hidden="true" />}
                  </button>
                  <button type="button" className="tsk-row" onClick={() => (t.mine || t.pool) && onOpen(t)} disabled={!t.mine && !t.pool}>
                    <span className="tsk-title">{t.title}</span>
                    <span className="tsk-meta">
                      {t.due && <b className={t.due < today && !t.done ? 'is-late' : ''}>{dueLabel(t.due, today)}</b>}
                      {(t.account || !t.mine) && <span className="tsk-acct">{t.account && <i aria-hidden="true" />}{acctName(t)}</span>}
                      {t.pending && t.account && <em>Syncing</em>}
                    </span>
                    {t.notes && <small>{t.notes}</small>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </section>
  );
}

/** Type one task or a few; Claude reads the days; pick where they live; Add. */
function AddForm({ initial, projects, accounts, whereId, onWhere, onAdd }) {
  const [text, setText] = useState(initial || '');
  const [busy, setBusy] = useState(false);
  const field = useRef(null);
  const going = useRef(false);
  const rules = useMemo(() => (text.trim() ? parseTaskBatch(text, new Date()) : []), [text]);
  const smart = useSmartAdd('tasks', text, rules, { projects: projectOptions(projects) });
  const parsed = useMemo(() => (text.trim() ? withProjects(smart.items, projects) : null), [text, smart.items, projects]);
  useEffect(() => { const el = field.current; if (el) { el.focus({ preventScroll: true }); el.setSelectionRange(el.value.length, el.value.length); } }, []);
  useEffect(() => { const el = field.current; if (el) { el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 200)}px`; } }, [text]);
  // Enter adds on a computer; on a phone it starts a new line (the Add button adds). Shift+Enter is a new line everywhere.
  const onKey = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !window.matchMedia('(pointer: coarse)').matches) { e.preventDefault(); e.currentTarget.form.requestSubmit(); }
  };
  const submit = async (e) => {
    e.preventDefault();
    if (!text.trim() || going.current) return; // a ref, not state: two quick presses must not both get through
    going.current = true;
    setBusy(true);
    // Add saves what the preview shows right now; waiting on Claude's reading is what made saving slow.
    const items = parsed;
    const ok = items.length ? await onAdd(items) : false;
    going.current = false;
    setBusy(false);
    if (ok) setText('');
  };
  return (
    <form className="tsk-addform" onSubmit={submit}>
      <label className="tsk-field">What to do
        <textarea ref={field} rows={2} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} maxLength={2000}
          placeholder={'buy hay tomorrow\ntoday: Walmart, gas, CVS\nFriday: mow, clean house'} />
      </label>
      {parsed && (parsed.length > 0
        ? <ul className="tsk-preview hs-card" aria-live="polite" aria-label="Tasks to add">
          {parsed.map((t, i) => { const pr = projects?.find((p) => p.id === t.project_id); return <li key={i}><span>{t.title}{pr && <em className="tsk-proj"> · {pr.name}</em>}</span><b>{dueText(t.due)}</b></li>; })}
        </ul>
        : <p className="tsk-hint">Add a name</p>)}
      {parsed?.length > 0 && <p className="tsk-hint" aria-live="polite">{smart.pending ? 'Claude is reading this…' : smart.claude ? 'Read by Claude. Check the days, then Add.' : ''}</p>}
      <label className="tsk-field">Where it lives
        <select value={whereId || 'hive'} onChange={(e) => onWhere(e.target.value)}>
          <option value="hive">Hive only</option>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.email} (Google Tasks)</option>)}
        </select>
      </label>
      <div className="tsk-formfoot">
        <button type="submit" className="hs-btn" disabled={!parsed?.length || busy}>{busy ? 'Saving…' : parsed?.length > 1 ? `Add ${parsed.length} tasks` : 'Add'}</button>
        {!parsed?.length && <span className="tsk-hint">Type a task to add it.</span>}
      </div>
    </form>
  );
}

/** Change or delete one of your tasks: on the back of a card, or in the sheet from the list. */
function TaskEditor({ task, onCancel, onDone, compact }) {
  const [form, setForm] = useState({ title: task.title, notes: task.notes || '', due: task.due || '', shared: Boolean(task.shared) });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sure, setSure] = useState(false);
  const id = useId();
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const send = async (method, body, done) => {
    setBusy(true); setErr('');
    const r = await callApi('/api/tasks', { method, body });
    if (!live.current) return;
    setBusy(false);
    if (r.ok) onDone(done); else setErr(r.data?.error || 'Couldn’t save that. Try again.');
  };
  const save = (e) => {
    e.preventDefault();
    send('PATCH', { id: task.id, title: form.title, notes: form.notes, due: form.due || null, ...(task.account_id ? {} : { shared: form.shared }) }, 'Task saved.');
  };
  return (
    <form className={`tsk-editor${compact ? ' is-compact' : ''}`} onSubmit={save} aria-label="Edit task">
      {compact && <h3 className="tsk-editor-title">Edit task</h3>}
      <label className="tsk-field" htmlFor={`${id}-n`}>Name<input id={`${id}-n`} value={form.title} onChange={set('title')} maxLength={500} required autoFocus /></label>
      <label className="tsk-field" htmlFor={`${id}-d`}>Due<input id={`${id}-d`} type="date" value={form.due} onChange={set('due')} /></label>
      <label className="tsk-field" htmlFor={`${id}-t`}>Notes<textarea id={`${id}-t`} value={form.notes} onChange={set('notes')} rows={compact ? 2 : 4} maxLength={8000} /></label>
      {task.account_id
        ? <p className="tsk-which"><i style={{ background: colorOf(task.color) }} aria-hidden="true" />Kept in sync with {task.account}</p>
        : <label className="tsk-check"><input type="checkbox" checked={form.shared} onChange={set('shared')} />Household can see this task</label>}
      {err && <p className="tsk-err" role="alert">{err}</p>}
      <div className="tsk-formfoot">
        {sure
          ? <><button type="button" className="hs-btn quiet" onClick={() => setSure(false)}>Keep</button><button type="button" className="hs-btn is-danger" disabled={busy} onClick={() => send('DELETE', { id: task.id }, 'Task deleted.')}>Delete it</button></>
          : <button type="button" className="tsk-del" onClick={() => setSure(true)}><Trash weight="bold" aria-hidden="true" />Delete</button>}
        <span className="tsk-grow" />
        <button type="button" className="hs-btn quiet" onClick={onCancel}>Cancel</button>
        <button type="submit" className="hs-btn" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
      </div>
    </form>
  );
}
