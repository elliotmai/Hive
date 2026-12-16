import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Archive, CaretLeft, ListChecks, MagnifyingGlass, Note, PushPin, Sparkle, Trash, UsersThree, X } from '@phosphor-icons/react';
import '@/styles/notes.css';
import { callApi } from '@/data/api';
import { useSmartAdd } from './useSmartAdd';
import { bodyLines, filterNotes, labelsIn, noteFound, parseNoteSmart, progressOf, sortNotes, toggleChecklist, toggleLine } from './notesModel';

/**
 * Notes: your own notes and checklists, kept in Hive. Pin the ones you want
 * on top, give them labels, search them, tick checklist lines right on the
 * card. A note is private unless you turn "Household can see this note" on;
 * other people's shared notes are for looking (netlify/functions/notes.mjs).
 *
 * The whole view sits in [data-private] (Hive.jsx), so usage tracking never
 * names what's tapped here.
 */
const store = {
  get: (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* storage may be blocked */ } },
};
const HOUSEHOLD_KEY = 'hive.notes.household';
const CACHE_KEY = 'hive.notes.cache';
const cacheRead = () => { try { return JSON.parse(store.get(CACHE_KEY, 'null')); } catch { return null; } };

export function Notes({ onHome, signedIn }) {
  const [household, setHousehold] = useState(() => store.get(HOUSEHOLD_KEY, '1') !== '0');
  const [state, setState] = useState(() => { const c = cacheRead(); return c ? { loading: true, ...c } : { loading: true }; });
  const [query, setQuery] = useState('');
  const [label, setLabel] = useState('');
  const [archived, setArchived] = useState(false);
  const [edit, setEdit] = useState(null); // a note, or {} for a new one
  const [note, setNote] = useState(null);
  const [quick, setQuick] = useState('');
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);
  const rules = useMemo(() => (quick.trim() ? [parseNoteSmart(quick)].filter((x) => x.title || x.body) : []), [quick]);
  const smart = useSmartAdd('notes', quick, rules);
  const parsed = quick.trim() ? smart.items : null;
  const [busyAdd, setBusyAdd] = useState(false);
  const adding = useRef(false);
  const addQuick = async (e) => {
    e.preventDefault();
    if (!quick.trim() || adding.current) return; // a ref, not state: two quick presses must not both get through
    adding.current = true;
    setBusyAdd(true);
    if (smart.pending) { await smart.refresh(); adding.current = false; if (live.current) setBusyAdd(false); return; } // show Claude's reading first
    const list = await smart.settle();
    const typed = quick;
    setQuick('');
    adding.current = false;
    setBusyAdd(false);
    if (!live.current || !list.length) return;
    const rs = await Promise.all(list.map((n) => callApi('/api/notes', { method: 'POST', body: { title: n.title, body: n.body, labels: (n.labels || []).join(', '), pinned: Boolean(n.pinned), shared: Boolean(n.shared) } })));
    if (!live.current) return;
    if (rs.some((r) => !r.ok)) { setQuick(typed); setNote(rs.find((r) => !r.ok).data?.error || 'Couldn’t add that. Try again.'); load(); return; }
    setNote(list.length > 1 ? `Added ${list.length} notes.` : `Added “${list[0].title || list[0].body.split('\n')[0]}”.`);
    load();
  };

  const load = useCallback(async () => {
    const r = await callApi(`/api/notes${household ? '?household=1' : ''}`);
    if (!live.current) return;
    if (r.ok) { setState({ loading: false, notes: r.data.notes }); store.set(CACHE_KEY, JSON.stringify({ notes: r.data.notes })); }
    else setState((s) => ({ ...s, loading: false, error: r.data?.error || 'Notes couldn’t load. Try again.' }));
  }, [household]);
  useEffect(() => { if (signedIn) load(); }, [signedIn, load]);

  const all = state.notes || [];
  const labels = useMemo(() => labelsIn(all.filter((n) => Boolean(n.archived) === archived)), [all, archived]);
  const shown = useMemo(() => sortNotes(filterNotes(all, { query, label, archived })), [all, query, label, archived]);
  const flip = () => setHousehold((v) => { store.set(HOUSEHOLD_KEY, v ? '0' : '1'); return !v; });

  const patchLocal = (id, patch) => setState((s) => ({ ...s, notes: s.notes.map((n) => (n.id === id ? { ...n, ...patch } : n)) }));
  const save = async (n, patch) => {
    patchLocal(n.id, patch);
    const r = await callApi('/api/notes', { method: 'PATCH', body: { id: n.id, ...patch } });
    if (!live.current) return;
    if (!r.ok) { setNote(r.data?.error || 'Couldn’t save that. Try again.'); load(); }
  };
  const tick = (n, i) => save(n, { body: toggleLine(n.body, i) });

  return (
    <div className="nts">
      <header className="nts-top">
        <button type="button" className="nts-home" onClick={onHome}><CaretLeft weight="bold" aria-hidden="true" />Hive</button>
        <h1><Note weight="bold" aria-hidden="true" />Notes</h1>
        <button type="button" className="nts-chip" aria-pressed={archived} onClick={() => { setArchived((v) => !v); setLabel(''); }}><Archive weight="bold" aria-hidden="true" />Archive</button>
        <button type="button" className="nts-chip" aria-pressed={household} onClick={flip}><UsersThree weight="bold" aria-hidden="true" />Household</button>
      </header>
      <main className="nts-main">
        <div className="nts-page">
          {!signedIn && <div className="nts-empty"><h2>Sign in to Hive to see your notes</h2><p>Notes follow you, so Hive needs to know it’s you.</p></div>}
          {signedIn && (
            <>
              {!archived && (
                <form className="nts-quick" onSubmit={addQuick}>
                  <Sparkle weight="fill" aria-hidden="true" />
                  <input value={quick} onChange={(e) => setQuick(e.target.value)} placeholder="Add: gate code: 4417 #farm" aria-label="Add a note by typing it" maxLength={500} />
                  <button type="submit" disabled={!parsed?.length || busyAdd}>{busyAdd ? 'Reading…' : 'Add'}</button>
                  {parsed?.length > 0 && (
                    <ul className="nts-preview" aria-live="polite" aria-label="Notes to add">
                      {parsed.map((n, i) => <li key={i}><span>{n.title || n.body.split('\n')[0]}</span><b>{noteFound(n).join(' · ') || 'Plain note'}</b></li>)}
                      {(smart.pending || smart.claude) && <li className="nts-hint">{smart.pending ? 'Claude is reading this…' : 'Read by Claude. Check it, then Add.'}</li>}
                    </ul>
                  )}
                  </form>
              )}
              <div className="nts-bar">
                <label className="nts-search"><MagnifyingGlass weight="bold" aria-hidden="true" />
                  <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search notes" aria-label="Search notes" />
                </label>
                {!archived && <button type="button" className="nts-new" onClick={() => setEdit({})}>New note</button>}
              </div>
              {labels.length > 0 && (
                <ul className="nts-labels" aria-label="Labels">
                  {labels.map((l) => <li key={l}><button type="button" aria-pressed={label === l} onClick={() => setLabel(label === l ? '' : l)}>{l}</button></li>)}
                </ul>
              )}
              {note && <div className="nts-note" role="status"><span>{note}</span><button type="button" onClick={() => setNote(null)} aria-label="Dismiss"><X weight="bold" aria-hidden="true" /></button></div>}
              {state.error && !all.length && <div className="nts-empty"><h2>Notes couldn’t load</h2><p>{state.error}</p></div>}
              {state.loading && !all.length && !state.error && <p className="nts-quiet">Loading…</p>}
              {!state.loading && !state.error && !shown.length && (
                <div className="nts-empty">
                  <h2>{query || label ? 'No note matches' : archived ? 'Nothing archived' : 'No notes yet'}</h2>
                  <p>{query || label ? 'Try fewer words, or clear the label.' : archived ? 'Notes you archive wait here, out of the way.' : 'Take a note for anything you want to find again: a gate code, a packing list, a recipe idea. Start a checklist with a dash and a box.'}</p>
                </div>
              )}
              <ul className="nts-grid">
                {shown.map((n) => {
                  const lines = bodyLines(n.body);
                  const shownLines = lines.filter((l) => l.box || l.text.trim()).slice(0, 8);
                  const more = lines.filter((l) => l.box || l.text.trim()).length - shownLines.length;
                  return (
                    <li key={n.id} className={`nts-card${n.pinned ? ' is-pinned' : ''}${n.mine ? '' : ' is-theirs'}`}>
                      <button type="button" className="nts-open" onClick={() => n.mine && setEdit(n)} disabled={!n.mine} aria-label={`${n.mine ? 'Open' : 'Shared by ' + n.owner + ':'} ${n.title || 'note'}`}>
                        {n.pinned && <PushPin weight="fill" className="nts-pin" aria-label="Pinned" />}
                        {n.title && <h2>{n.title}</h2>}
                      </button>
                      <div className="nts-body">
                        {shownLines.map((l) => l.box
                          ? (
                            <label key={l.i} className={`nts-line is-box${l.done ? ' is-done' : ''}`}>
                              <input type="checkbox" checked={l.done} disabled={!n.mine} onChange={() => tick(n, l.i)} /><span>{l.text}</span>
                            </label>
                          )
                          : <p key={l.i}>{l.text}</p>)}
                        {more > 0 && <small>+{more} more</small>}
                      </div>
                      <footer>
                        {progressOf(n.body) && <small>{progressOf(n.body)}</small>}
                        {(n.labels || []).map((l) => <span key={l} className="nts-tag">{l}</span>)}
                        {!n.mine && <small className="nts-by">{n.owner}</small>}
                        {n.mine && n.shared && <UsersThree weight="bold" aria-label="Household can see this" className="nts-shared" />}
                      </footer>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
      </main>
      {edit && <NoteSheet note={edit} onClose={() => setEdit(null)} onDone={(text) => { setEdit(null); setNote(text); load(); }} />}
    </div>
  );
}

/** Take a note, or change, archive, share or delete one of yours. */
function NoteSheet({ note, onClose, onDone }) {
  const isNew = !note.id;
  const [form, setForm] = useState({ title: note.title || '', body: note.body || '', labels: (note.labels || []).join(', '), pinned: Boolean(note.pinned), shared: Boolean(note.shared) });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sure, setSure] = useState(false);
  const live = useRef(true);
  useEffect(() => () => { live.current = false; }, []);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const send = async (method, body, done) => {
    setBusy(true); setErr('');
    const r = await callApi('/api/notes', { method, body });
    if (!live.current) return;
    setBusy(false);
    if (r.ok) onDone(done); else setErr(r.data?.error || 'Couldn’t save that. Try again.');
  };
  const submit = (e) => {
    e.preventDefault();
    const fields = { title: form.title, body: form.body, labels: form.labels, pinned: form.pinned, shared: form.shared };
    if (isNew) send('POST', fields, 'Note saved.'); else send('PATCH', { id: note.id, ...fields }, 'Note saved.');
  };
  return (
    <div className="nts-scrim" onClick={onClose}>
      <form className="nts-sheet" role="dialog" aria-modal="true" aria-label={isNew ? 'Take a note' : 'Edit note'} onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <header>
          <h2>{isNew ? 'Take a note' : 'Edit note'}</h2>
          <button type="button" className={form.pinned ? 'is-on' : ''} aria-pressed={form.pinned} aria-label="Pin to the top" onClick={() => setForm((f) => ({ ...f, pinned: !f.pinned }))}><PushPin weight={form.pinned ? 'fill' : 'bold'} aria-hidden="true" /></button>
          <button type="button" onClick={onClose} aria-label="Close"><X weight="bold" aria-hidden="true" /></button>
        </header>
        <input className="nts-title" value={form.title} onChange={set('title')} placeholder="Title" maxLength={200} aria-label="Title" autoFocus={isNew} />
        <textarea value={form.body} onChange={set('body')} rows={9} maxLength={20000} placeholder="Write here. Lines starting “- [ ]” are checklist items." aria-label="Note" />
        <div className="nts-tools">
          <button type="button" className="nts-chip" onClick={() => setForm((f) => ({ ...f, body: toggleChecklist(f.body) }))}><ListChecks weight="bold" aria-hidden="true" />Checklist</button>
        </div>
        <label>Labels<input value={form.labels} onChange={set('labels')} placeholder="farm, kitchen" aria-label="Labels, separated by commas" /></label>
        <label className="nts-check"><input type="checkbox" checked={form.shared} onChange={set('shared')} />Household can see this note</label>
        {err && <p className="nts-err" role="alert">{err}</p>}
        <footer>
          {!isNew && (sure
            ? <><button type="button" className="nts-btn" onClick={() => setSure(false)}>Keep</button><button type="button" className="nts-btn is-danger" disabled={busy} onClick={() => send('DELETE', { id: note.id }, 'Note deleted.')}>Delete it</button></>
            : <><button type="button" className="nts-btn" onClick={() => setSure(true)}><Trash weight="bold" aria-hidden="true" />Delete</button>
              <button type="button" className="nts-btn" disabled={busy} onClick={() => send('PATCH', { id: note.id, archived: !note.archived }, note.archived ? 'Note restored.' : 'Note archived.')}><Archive weight="bold" aria-hidden="true" />{note.archived ? 'Restore' : 'Archive'}</button></>)}
          <button type="submit" className="nts-btn is-primary" disabled={busy || (!form.title.trim() && !form.body.trim())}>{busy ? 'Saving…' : 'Save'}</button>
        </footer>
      </form>
    </div>
  );
}
