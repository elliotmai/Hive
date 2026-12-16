import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowClockwise, CaretLeft, CheckCircle, Circle, Sparkle, Trash, UsersThree, Warning, X } from '@phosphor-icons/react';
import '@/styles/tasks.css';
import { callApi } from '@/data/api';
import { linkGoogle, loginToOffer } from './googleLink';
import { colorOf } from './calendarModel';
import { dueLabel, dueText, groupTasks, parseTaskBatch, todayKey } from './tasksModel';
import { useSmartAdd } from './useSmartAdd';

/**
 * Tasks: Hive's own list. A task can live on one of the Google accounts you
 * linked in Settings (kept in step with Google Tasks both ways), or stay in
 * Hive. Type a line to add one ("buy hay tomorrow"), tap the circle to finish
 * it, tap the words to change it. Another person's shared tasks are for
 * looking (netlify/functions/tasks.mjs).
 *
 * The whole view sits in [data-private] (Hive.jsx), so usage tracking never
 * names what's tapped here.
 */
const store = {
  get: (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage may be blocked */ } },
};
const HOUSEHOLD_KEY = 'hive.tasks.household';
const CACHE_KEY = 'hive.tasks.cache';
const WHERE_KEY = 'hive.tasks.where';

const cacheRead = () => { try { return JSON.parse(store.get(CACHE_KEY, 'null')); } catch { return null; } };

export function Tasks({ onHome, signedIn, loginEmail = '' }) {
  const [household, setHousehold] = useState(() => store.get(HOUSEHOLD_KEY, '1') !== '0');
  const [state, setState] = useState(() => { const c = cacheRead(); return c ? { loading: true, stale: true, ...c } : { loading: true }; });
  const [text, setText] = useState('');
  const [where, setWhere] = useState(() => store.get(WHERE_KEY, 'auto'));
  const [edit, setEdit] = useState(null);
  const [note, setNote] = useState(null);
  const [linked, setLinked] = useState(null);
  const [showDone, setShowDone] = useState(false);
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);

  const load = useCallback(async (sync = true) => {
    const r = await callApi(`/api/tasks?${sync ? 'sync=1&' : ''}${household ? 'household=1' : ''}`);
    if (!live.current) return;
    if (r.ok) {
      setState({ loading: false, ...r.data });
      store.set(CACHE_KEY, JSON.stringify({ tasks: r.data.tasks, accounts: r.data.accounts, problems: r.data.problems }));
    } else setState((s) => ({ ...s, loading: false, error: r.data?.error || 'Tasks couldn’t load. Try again.' }));
  }, [household]);
  // Show what Hive has right away; trade with Google in a second, slower pass.
  useEffect(() => { if (signedIn) load(false).then(() => load(true)); }, [signedIn, load]);
  useEffect(() => {
    if (!signedIn) return;
    callApi('/api/google/accounts').then((r) => { if (live.current && r.ok) setLinked(r.data.accounts || []); });
  }, [signedIn]);

  const today = todayKey();
  const rules = useMemo(() => (text.trim() ? parseTaskBatch(text, new Date()) : []), [text]);
  const smart = useSmartAdd('tasks', text, rules);
  const parsed = text.trim() ? smart.items : null;
  const tasks = state.tasks || [];
  const groups = useMemo(() => groupTasks(tasks, today), [tasks, today]);
  const accounts = (state.accounts || []).filter((a) => a.status === 'ok');
  // Unless you chose Hive only, a new task goes to your first linked account, so it reaches Google.
  const whereId = where === 'hive' ? '' : accounts.some((a) => a.id === where) ? where : (accounts[0]?.id || '');
  const offer = linked ? loginToOffer(linked, loginEmail) : '';

  const flip = () => setHousehold((v) => { store.set(HOUSEHOLD_KEY, v ? '0' : '1'); return !v; });
  const pick = (v) => { setWhere(v); store.set(WHERE_KEY, v); };
  const patchLocal = (id, patch) => setState((s) => ({ ...s, tasks: s.tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));

  const [busyAdd, setBusyAdd] = useState(false);
  const adding = useRef(false);
  const fieldRef = useRef(null);
  // Enter adds on a computer; on a phone it starts a new line (the Add button adds). Shift+Enter is a new line everywhere.
  const onKey = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !window.matchMedia('(pointer: coarse)').matches) { e.preventDefault(); e.currentTarget.form.requestSubmit(); }
  };
  useEffect(() => { const el = fieldRef.current; if (el) { el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 160)}px`; } }, [text, parsed?.length]); // the Add button widens with the count, which rewraps the text

  const add = async (e) => {
    e.preventDefault();
    if (!text.trim() || adding.current) return; // a ref, not state: two quick presses must not both get through
    adding.current = true;
    setBusyAdd(true);
    if (smart.pending) { await smart.refresh(); adding.current = false; if (live.current) setBusyAdd(false); return; } // show Claude's reading first
    const list = await smart.settle();
    const typed = text;
    setText('');
    adding.current = false;
    setBusyAdd(false);
    if (!live.current || !list.length) return;
    // One request for the lot: the server adds them and syncs with Google once.
    const r = await callApi('/api/tasks', { method: 'POST', body: { items: list.map((t) => ({ title: t.title, due: t.due })), accountId: whereId || undefined } });
    if (!live.current) return;
    if (!r.ok) {
      setText(typed);
      setNote({ text: r.data?.error || 'Couldn’t add that. Try again.', bad: true });
    } else if (list.length > 1) setNote({ text: `Added ${list.length} tasks.` });
    load(false);
  };
  const tick = async (t) => {
    if (!t.mine) return;
    const done = !t.done;
    patchLocal(t.id, { done, done_at: done ? new Date().toISOString() : null });
    const r = await callApi('/api/tasks', { method: 'PATCH', body: { id: t.id, done } });
    if (!live.current) return;
    if (!r.ok) { patchLocal(t.id, { done: !done }); setNote({ text: r.data?.error || 'Couldn’t save that. Try again.', bad: true }); }
  };
  const startLink = async (hint) => {
    const r = await linkGoogle(hint);
    if (!r.ok && live.current) setNote({ text: r.error, bad: true });
  };

  const empty = signedIn && !state.loading && !state.error && !tasks.length;

  return (
    <div className="tsk">
      <header className="tsk-top">
        <button type="button" className="tsk-home" onClick={onHome}><CaretLeft weight="bold" aria-hidden="true" />Hive</button>
        <h1><CheckCircle weight="bold" aria-hidden="true" />Tasks</h1>
        <button type="button" className="tsk-icon" onClick={() => load(true)} aria-label="Refresh"><ArrowClockwise weight="bold" aria-hidden="true" className={state.loading ? 'is-spin' : ''} /></button>
        <button type="button" className="tsk-chip" aria-pressed={household} onClick={flip}><UsersThree weight="bold" aria-hidden="true" />Household</button>
      </header>

      <main className="tsk-main">
        <div className="tsk-page">
          {!signedIn && <div className="tsk-empty"><h2>Sign in to Hive to see your tasks</h2><p>Tasks follow you, so Hive needs to know it’s you.</p></div>}
          {signedIn && (
            <form className="tsk-add" onSubmit={add}>
              <Sparkle weight="fill" aria-hidden="true" />
              <textarea ref={fieldRef} rows={1} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} placeholder="Add: buy hay tomorrow, or &#10;today: Walmart, gas, CVS&#10;Friday: mow, clean house" aria-label="Add tasks" maxLength={2000} />
              <select value={whereId || 'hive'} onChange={(e) => pick(e.target.value)} aria-label="Where it lives">
                <option value="hive">Hive only</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.email}</option>)}
              </select>
              <button type="submit" disabled={!parsed?.length || busyAdd}>{busyAdd ? 'Reading…' : parsed?.length > 1 ? `Add ${parsed.length}` : 'Add'}</button>
              {parsed && (parsed.length > 0
                ? <ul className="tsk-preview" aria-live="polite" aria-label="Tasks to add">
                  {parsed.map((t, i) => <li key={i}><span>{t.title}</span><b>{dueText(t.due)}</b></li>)}
                </ul>
                : <p className="tsk-preview">Add a name</p>)}
            {parsed?.length > 0 && <p className="tsk-hint" aria-live="polite">{smart.pending ? 'Claude is reading this…' : smart.claude ? 'Read by Claude. Check the days, then Add.' : ''}</p>}
            </form>
          )}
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
          {state.error && !tasks.length && <div className="tsk-empty"><h2>Tasks couldn’t load</h2><p>{state.error}</p></div>}
          {state.loading && !tasks.length && !state.error && <p className="tsk-quiet">Loading…</p>}
          {empty && (
            <div className="tsk-empty">
              <h2>Nothing to do</h2>
              <p>Type a task above. Link a Google account and your Google Tasks show up here too, and anything you add can go back to Google.</p>
              {!accounts.length && <button type="button" className="tsk-btn is-primary" onClick={() => startLink(offer || undefined)}>{loginEmail ? `Link ${offer || loginEmail}` : 'Link a Google account'}</button>}
            </div>
          )}

          {groups.map((g) => (
            <section key={g.key} className={`tsk-group is-${g.key}`}>
              {g.key === 'done'
                ? <h2><button type="button" onClick={() => setShowDone((v) => !v)} aria-expanded={showDone}>{g.label}<span>{g.tasks.length}</span></button></h2>
                : <h2>{g.label}<span>{g.tasks.length}</span></h2>}
              {(g.key !== 'done' || showDone) && (
                <ul>
                  {g.tasks.map((t) => (
                    <li key={t.id} className={`${t.done ? 'is-done' : ''}${t.mine ? '' : ' is-theirs'}`} style={t.account ? { '--ev': colorOf(t.color) } : undefined}>
                      <button type="button" className="tsk-tick" onClick={() => tick(t)} disabled={!t.mine} aria-label={t.done ? `Mark “${t.title}” not done` : `Mark “${t.title}” done`} aria-pressed={t.done}>
                        {t.done ? <CheckCircle weight="fill" aria-hidden="true" /> : <Circle weight="bold" aria-hidden="true" />}
                      </button>
                      <button type="button" className="tsk-row" onClick={() => t.mine && setEdit(t)} disabled={!t.mine}>
                        <span className="tsk-title">{t.title}</span>
                        <span className="tsk-meta">
                          {t.due && <b className={t.due < today && !t.done ? 'is-late' : ''}>{dueLabel(t.due, today)}</b>}
                          {t.account && <span className="tsk-acct"><i aria-hidden="true" />{t.mine ? t.account.split('@')[0] : t.owner}</span>}
                          {!t.account && !t.mine && <span className="tsk-acct">{t.owner}</span>}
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
        </div>
      </main>
      {edit && <TaskSheet task={edit} onClose={() => setEdit(null)} onDone={(text) => { setEdit(null); setNote({ text }); load(false); }} />}
    </div>
  );
}

/** Change or delete one of your tasks. */
function TaskSheet({ task, onClose, onDone }) {
  const [form, setForm] = useState({ title: task.title, notes: task.notes || '', due: task.due || '', shared: Boolean(task.shared) });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sure, setSure] = useState(false);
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
    <div className="tsk-scrim" onClick={onClose}>
      <form className="tsk-sheet" role="dialog" aria-modal="true" aria-label="Edit task" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <header><h2>Edit task</h2><button type="button" onClick={onClose} aria-label="Close"><X weight="bold" aria-hidden="true" /></button></header>
        <label>Name<input value={form.title} onChange={set('title')} maxLength={500} required autoFocus /></label>
        <label>Due<input type="date" value={form.due} onChange={set('due')} /></label>
        <label>Notes<textarea value={form.notes} onChange={set('notes')} rows={4} maxLength={8000} /></label>
        {task.account_id
          ? <p className="tsk-which"><i style={{ background: colorOf(task.color) }} aria-hidden="true" />Kept in sync with {task.account}</p>
          : <label className="tsk-check"><input type="checkbox" checked={form.shared} onChange={set('shared')} />Household can see this task</label>}
        {err && <p className="tsk-err" role="alert">{err}</p>}
        <footer>
          {sure
            ? <><button type="button" className="tsk-btn" onClick={() => setSure(false)}>Keep</button><button type="button" className="tsk-btn is-danger" disabled={busy} onClick={() => send('DELETE', { id: task.id }, 'Task deleted.')}>Delete it</button></>
            : <button type="button" className="tsk-btn" onClick={() => setSure(true)}><Trash weight="bold" aria-hidden="true" />Delete</button>}
          <button type="submit" className="tsk-btn is-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </footer>
      </form>
    </div>
  );
}
