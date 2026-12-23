import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Archive, ArrowCounterClockwise, ArrowSquareOut, CaretDown, CaretUp, Check, GridFour, ListChecks, MagnifyingGlass, Palette, Paperclip, Plus, PushPin, Sparkle, Trash, UsersThree, X } from '@phosphor-icons/react';
import '@/styles/notes.css';
import { callApi } from '@/data/api';
import { AppShell, DetailSheet, ShellButton, useListView, wantsAssistant } from './shell';
import { useSmartAdd } from './useSmartAdd';
import { createDrawer } from './notesDrawer/scene';
import { homePlace } from './daylight/almanacData';
import {
  PAPERS, PAPER_NAMES, bodyLines, cardOf, drawerCards, drawersOf, filterNotes, labelsIn, noteFound,
  paperOf, parseNoteSmart, progressOf, sortNotes, toggleChecklist, toggleLine,
} from './notesModel';

/**
 * Notes: your own notes and checklists, kept in Hive, in a card drawer
 * (docs/redesign-shell.md; mockup "Notes: card drawer"). A steel drawer of index
 * cards stands in front of the real sky. The front card is readable, older ones
 * peek behind it as title strips, newer ones fall forward below. Drag up or
 * down to flip, swipe sideways to change drawer (a drawer is a label), tap the
 * front card to open it. Every gesture has a button. Spread lays the cards out
 * as tiles. The list is one tap away: search, labels, the archive, and quick add
 * by typing. A note is private unless "Household can see this note" is on;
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
const readJson = (k, d) => { try { return JSON.parse(store.get(k, 'null')) ?? d; } catch { return d; } };

export function Notes({ onHome, signedIn }) {
  const [household, setHousehold] = useState(() => store.get(HOUSEHOLD_KEY, '1') !== '0');
  const [state, setState] = useState(() => { const c = readJson(CACHE_KEY, null); return c ? { loading: true, ...c } : { loading: true }; });
  const [query, setQuery] = useState('');
  const [label, setLabel] = useState('');
  const [archived, setArchived] = useState(false);
  const [drawer, setDrawer] = useState(''); // the open drawer: '' is all notes, else a label
  const [spread, setSpread] = useState(false);
  const [focus, setFocus] = useState(null); // a card to bring to the front
  const [edit, setEdit] = useState(null); // a note, or {} for a new one
  const [note, setNote] = useState(null); // { text, undo? }
  const list = useListView('notes');
  const live = useRef(true);
  const searchRef = useRef(null);
  useEffect(() => () => { live.current = false; }, []);
  const say = (text, undo) => setNote(text ? { text, undo } : null);
  useEffect(() => { // a message goes by itself; one with Undo stays a little longer
    if (!note) return undefined;
    const t = setTimeout(() => setNote(null), note.undo ? 9000 : 5000);
    return () => clearTimeout(t);
  }, [note]);

  const load = useCallback(async () => {
    const r = await callApi(`/api/notes${household ? '?household=1' : ''}`);
    if (!live.current) return;
    if (r.ok) { setState({ loading: false, notes: r.data.notes }); store.set(CACHE_KEY, JSON.stringify({ notes: r.data.notes })); }
    else setState((s) => ({ ...s, loading: false, error: r.data?.error || 'Notes couldn’t load. Try again.' }));
  }, [household]);
  useEffect(() => { if (signedIn) load(); }, [signedIn, load]);

  const all = useMemo(() => state.notes || [], [state.notes]);
  const drawers = useMemo(() => drawersOf(all), [all]);
  const open = drawers.some((d) => d.key === drawer) ? drawer : ''; // a drawer whose last card left closes itself
  const cards = useMemo(() => drawerCards(all, { label: open }), [all, open]);
  const flip = () => setHousehold((v) => { store.set(HOUSEHOLD_KEY, v ? '0' : '1'); return !v; });
  const patchLocal = (id, patch) => setState((s) => ({ ...s, notes: (s.notes || []).map((n) => (n.id === id ? { ...n, ...patch } : n)) }));
  const save = async (n, patch) => {
    patchLocal(n.id, patch);
    const r = await callApi('/api/notes', { method: 'PATCH', body: { id: n.id, ...patch } });
    if (!live.current) return;
    if (!r.ok) { say(r.data?.error || 'Couldn’t save that. Try again.'); load(); }
  };
  const tick = (n, i) => save(n, { body: toggleLine(n.body, i) });
  const archive = (n) => {
    save(n, { archived: true });
    say(`Archived “${n.title || 'note'}”.`, () => { say(null); save(n, { archived: false }); });
  };

  // Typing in the Ask bar adds a card (find is the magnifier). Undo deletes it again.
  const add = async (text) => {
    if (wantsAssistant(text) && !/^(remember|tell|forget)\b/i.test(text.trim())) return false; // a question or a change goes to Ask Hive; "remember gate 4417" stays a card
    const p = parseNoteSmart(text);
    if (!p.title && !p.body) return;
    const r = await callApi('/api/notes', { method: 'POST', body: { title: p.title, body: p.body, labels: p.labels.join(', '), pinned: p.pinned, shared: p.shared } });
    if (!live.current) return;
    if (!r.ok) { say(r.data?.error || 'Couldn’t add that. Try again.'); return; }
    const id = r.data?.id;
    setDrawer(''); setSpread(false); setFocus(id || null);
    say(`Added “${p.title || p.body.split('\n')[0]}”.`, id ? async () => {
      say(null);
      const d = await callApi('/api/notes', { method: 'DELETE', body: { id } });
      if (live.current) { if (d.ok) say('Card removed.'); else say(d.data?.error || 'Couldn’t remove it.'); load(); }
    } : undefined);
    load();
  };

  const showDrawer = !list.on && signedIn && !(state.error && !all.length) && !(state.loading && !all.length);

  return (
    <AppShell app="notes" onHome={onHome}
      list={{ ...list, objectLabel: 'Drawer' }}
      actions={(
        <>
          {!list.on && <ShellButton icon={GridFour} label={spread ? 'Stack the cards again' : 'Spread the cards out'} pressed={spread} onClick={() => setSpread((v) => !v)} disabled={!signedIn || !cards.length} why={!signedIn ? 'Sign in to Hive first' : 'No cards to spread yet'} />}
          <ShellButton icon={UsersThree} label={household ? 'Hide the household’s shared notes' : 'Show the household’s shared notes'} pressed={household} onClick={flip} disabled={!signedIn} why="Sign in to Hive first" />
        </>
      )}
      ask={{ placeholder: 'Add a card: gate code: 4417 #farm', onAsk: add, assist: true, onChanged: load }}
      fab={{ icon: Plus, label: 'New note', onClick: () => setEdit({}), disabled: !signedIn }}
      className="nts">
      {!signedIn && <div className="nts-empty"><h2>Sign in to Hive to see your notes</h2><p>Notes follow you, so Hive needs to know it’s you.</p></div>}
      {signedIn && note && (
        <div className="nts-note" role="status">
          <span>{note.text}</span>
          {note.undo && <button type="button" className="nts-undo" onClick={note.undo}><ArrowCounterClockwise weight="bold" aria-hidden="true" />Undo</button>}
          <button type="button" onClick={() => say(null)} aria-label="Dismiss"><X weight="bold" aria-hidden="true" /></button>
        </div>
      )}
      {signedIn && state.error && !all.length && <div className="nts-empty"><h2>Notes couldn’t load</h2><p>{state.error}</p><button type="button" className="hs-btn" onClick={load}>Try again</button></div>}
      {signedIn && state.loading && !all.length && !state.error && <p className="nts-quiet">Loading your notes…</p>}
      {showDrawer && (
        <Drawer cards={cards} drawers={drawers} open={open} setOpen={setDrawer} spread={spread} setSpread={setSpread} focus={focus} onFocused={() => setFocus(null)}
          onEdit={setEdit} save={save} archive={archive} say={say} />
      )}
      {signedIn && list.on && (
        <NoteList all={all} loading={state.loading} error={state.error} query={query} setQuery={setQuery} label={label} setLabel={setLabel}
          archived={archived} setArchived={setArchived} onOpen={setEdit} onTick={tick} say={say} load={load} searchRef={searchRef} />
      )}
      {edit && <NoteSheet note={edit} onClose={() => setEdit(null)} onDone={(text) => { setEdit(null); say(text); load(); }} />}
    </AppShell>
  );
}

/* ---------- The card drawer ---------- */

function Drawer({ cards, drawers, open, setOpen, spread, setSpread, focus, onFocused, onEdit, save, archive, say }) {
  const host = useRef(null);
  const stageEl = useRef(null);
  const canvas = useRef(null);
  const scene = useRef(null);
  const [view, setView] = useState({ index: -1, count: 0, id: null, rect: null, lip: null });
  const [pop, setPop] = useState(false);
  const place = useMemo(() => homePlace(), []);
  const cur = useRef({});
  const front = cards[view.index] || null;
  const index = drawers.findIndex((d) => d.key === open);
  cur.current = { cards, drawers, index, onEdit, say, setOpen, setSpread };

  useLayoutEffect(() => {
    const s = createDrawer(canvas.current, {
      onView: (v) => { setView(v); if (!v.rect) setPop(false); },
      onOpen: (i) => { const n = cur.current.cards[i]; if (!n) return; if (n.mine) cur.current.onEdit(n); else cur.current.say(`Only ${n.owner} can change “${n.title || 'this note'}”.`); },
      onSpread: (v) => cur.current.setSpread(v),
      onDrawer: (dir) => {
        const { drawers: ds, index: at } = cur.current;
        if (ds.length < 2) return;
        const next = (at + dir + ds.length) % ds.length;
        s.set({ slide: dir * 90 });
        cur.current.setOpen(ds[next].key);
      },
    });
    scene.current = s;
    s.start();
    return () => s.stop();
  }, []);
  useLayoutEffect(() => {
    const el = host.current;
    const fit = () => {
      const h = el.getBoundingClientRect(), st = stageEl.current.getBoundingClientRect();
      scene.current.layout({ width: h.width, height: h.height, ratio: window.devicePixelRatio || 1, stage: { x: st.left - h.left, y: st.top - h.top, w: st.width, h: st.height } });
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { scene.current.set({ place }); }, [place]);
  useEffect(() => {
    const d = drawers.find((x) => x.key === open);
    scene.current.set({
      cards: cards.map(cardOf), drawer: open ? `#${d?.name || open}` : 'All notes', focus,
      emptyTitle: open ? 'No cards in this drawer' : 'Your drawer is empty',
      emptyText: open ? 'Pick another drawer, or add a card.' : 'Type in the bar below to add a card.',
    });
    if (focus && cards.some((n) => n.id === focus)) onFocused();
  }, [cards, drawers, open, focus, onFocused]);
  useEffect(() => { scene.current.setSpread(spread); }, [spread]);

  const lip = view.lip;
  const mine = front?.mine;
  const barW = 4 * 44;
  const r = view.rect;

  return (
    <div className="ntd" ref={host}>
      <canvas ref={canvas} className="ntd-canvas" tabIndex={0} role="application"
        aria-label="Card drawer. Up and down arrows flip through the cards, left and right change drawer, Enter opens the front card." />
      <div className="ntd-stage" ref={stageEl} aria-hidden="true" />
      <ul className="ntd-drawers" aria-label="Drawers">
        {drawers.map((d) => (
          <li key={d.key || 'all'}>
            <button type="button" aria-pressed={d.key === open} onClick={() => { setOpen(d.key); setSpread(false); }}>
              {d.key ? `#${d.name}` : d.name}<b>{d.count}</b>
            </button>
          </li>
        ))}
      </ul>
      {lip && (
        <div className="ntd-lip" style={{ left: lip.x, top: lip.y }}>
          <button type="button" onClick={() => scene.current.step(1)} disabled={view.index >= view.count - 1} aria-label="Older card" title={view.index >= view.count - 1 ? 'This is the oldest card' : 'Older card'}><CaretUp weight="bold" aria-hidden="true" /></button>
          <button type="button" onClick={() => scene.current.step(-1)} disabled={view.index <= 0} aria-label="Newer card" title={view.index <= 0 ? 'This is the newest card' : 'Newer card'}><CaretDown weight="bold" aria-hidden="true" /></button>
        </div>
      )}
      {r && front && (
        <div className="ntd-bar" style={{ left: r.x + r.w - barW - 6, top: r.foot + 2 }}>
          {pop && mine && (
            <div className="ntd-pop" role="group" aria-label="Paper color">
              {PAPERS.map((p) => (
                <button key={p} type="button" className={`ntd-sw paper-${p}`} aria-pressed={paperOf(front) === p} aria-label={PAPER_NAMES[p]} onClick={() => { save(front, { color: p }); setPop(false); }}>
                  {paperOf(front) === p && <Check weight="bold" aria-hidden="true" />}
                </button>
              ))}
            </div>
          )}
          {mine ? (
            <>
              <button type="button" onClick={() => onEdit(front)} aria-label="Open this card" title="Open"><ArrowSquareOut weight="bold" aria-hidden="true" /></button>
              <button type="button" onClick={() => save(front, { pinned: !front.pinned })} aria-pressed={Boolean(front.pinned)} aria-label={front.pinned ? 'Take the clip off' : 'Clip to the front'} title={front.pinned ? 'Unclip' : 'Clip'}><Paperclip weight={front.pinned ? 'fill' : 'bold'} aria-hidden="true" /></button>
              <button type="button" onClick={() => setPop((v) => !v)} aria-expanded={pop} aria-label="Paper color" title="Color"><Palette weight="bold" aria-hidden="true" /></button>
              <button type="button" onClick={() => archive(front)} aria-label="Archive this card" title="Archive"><Archive weight="bold" aria-hidden="true" /></button>
            </>
          ) : <span className="ntd-by">Shared by {front.owner}</span>}
        </div>
      )}
      <p className="hs-sr" aria-live="polite">{front ? `Card ${view.index + 1} of ${view.count}: ${front.title || 'Note'}` : ''}</p>
    </div>
  );
}

/* ---------- The list: search, labels, archive, quick add ---------- */

function NoteList({ all, loading, error, query, setQuery, label, setLabel, archived, setArchived, onOpen, onTick, say, load, searchRef }) {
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
    const items = await smart.settle();
    const typed = quick;
    setQuick('');
    adding.current = false;
    setBusyAdd(false);
    if (!live.current || !items.length) return;
    const rs = await Promise.all(items.map((n) => callApi('/api/notes', { method: 'POST', body: { title: n.title, body: n.body, labels: (n.labels || []).join(', '), pinned: Boolean(n.pinned), shared: Boolean(n.shared) } })));
    if (!live.current) return;
    if (rs.some((r) => !r.ok)) { setQuick(typed); say(rs.find((r) => !r.ok).data?.error || 'Couldn’t add that. Try again.'); load(); return; }
    say(items.length > 1 ? `Added ${items.length} notes.` : `Added “${items[0].title || items[0].body.split('\n')[0]}”.`);
    load();
  };

  const labels = useMemo(() => labelsIn(all.filter((n) => Boolean(n.archived) === archived)), [all, archived]);
  const shown = useMemo(() => sortNotes(filterNotes(all, { query, label, archived })), [all, query, label, archived]);

  return (
    <div className="nts-page">
      {!archived && (
        <form className="nts-quick" onSubmit={addQuick}>
          <Sparkle weight="fill" aria-hidden="true" />
          <input value={quick} onChange={(e) => setQuick(e.target.value)} placeholder="Add: gate code: 4417 #farm" aria-label="Add a note by typing it" maxLength={500} />
          <button type="submit" disabled={!parsed?.length || busyAdd} title={!parsed?.length ? 'Type a note first' : undefined}>{busyAdd ? 'Reading…' : 'Add'}</button>
          {parsed?.length > 0 && (
            <ul className="nts-preview" aria-live="polite" aria-label="Notes to add">
              {parsed.map((n, i) => <li key={i}><span>{n.title || n.body.split('\n')[0]}</span><b>{noteFound(n).join(', ') || 'Plain note'}</b></li>)}
              {(smart.pending || smart.claude) && <li className="nts-hint">{smart.pending ? 'Claude is reading this…' : 'Read by Claude. Check it, then Add.'}</li>}
            </ul>
          )}
        </form>
      )}
      <div className="nts-bar">
        <label className="nts-search"><MagnifyingGlass weight="bold" aria-hidden="true" />
          <input ref={searchRef} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search notes" aria-label="Search notes" />
        </label>
        <button type="button" className="nts-chip" aria-pressed={archived} onClick={() => { setArchived(!archived); setLabel(''); }}><Archive weight="bold" aria-hidden="true" />Archive</button>
      </div>
      {labels.length > 0 && (
        <ul className="nts-labels" aria-label="Labels">
          {labels.map((l) => <li key={l}><button type="button" aria-pressed={label === l} onClick={() => setLabel(label === l ? '' : l)}>#{l}</button></li>)}
        </ul>
      )}
      {!loading && !error && !shown.length && (
        <div className="nts-empty">
          <h2>{query || label ? 'No note matches' : archived ? 'Nothing archived' : 'No notes yet'}</h2>
          <p>{query || label ? 'Try fewer words, or clear the label.' : archived ? 'Notes you archive wait here, out of the way.' : 'Take a note for anything you want to find again: a gate code, a packing list, a recipe idea. Start a checklist with a dash and a box.'}</p>
          {(query || label) && <button type="button" className="hs-btn quiet" onClick={() => { setQuery(''); setLabel(''); }}>Clear search</button>}
        </div>
      )}
      <ul className="nts-list">
        {shown.map((n) => {
          const lines = bodyLines(n.body).filter((l) => l.box || l.text.trim());
          const top = lines.slice(0, 6);
          const more = lines.length - top.length;
          return (
            <li key={n.id} className={`nts-card paper-${paperOf(n)}${n.mine ? '' : ' is-theirs'}`}>
              <button type="button" className="nts-open" onClick={() => n.mine && onOpen(n)} aria-disabled={!n.mine || undefined}
                aria-label={n.mine ? `Open ${n.title || 'note'}` : `${n.title || 'Note'}, shared by ${n.owner}. Only ${n.owner} can change it.`}>
                {n.pinned && <PushPin weight="fill" className="nts-pin" aria-label="Pinned" />}
                {n.title ? <h2>{n.title}</h2> : <h2 className="nts-untitled">{top[0]?.text || 'Note'}</h2>}
              </button>
              <div className="nts-body">
                {top.map((l) => (l.box
                  ? (
                    <label key={l.i} className={`nts-line is-box${l.done ? ' is-done' : ''}`}>
                      <input type="checkbox" checked={l.done} disabled={!n.mine} onChange={() => onTick(n, l.i)} /><span>{l.text}</span>
                    </label>
                  )
                  : <p key={l.i}>{l.text}</p>))}
                {more > 0 && <small>+{more} more</small>}
              </div>
              <footer>
                {progressOf(n.body) && <small>{progressOf(n.body)}</small>}
                {(n.labels || []).map((l) => <span key={l} className="nts-tag">#{l}</span>)}
                {!n.mine && <small className="nts-by">{n.owner}</small>}
                {n.mine && n.shared && <UsersThree weight="bold" aria-label="Household can see this" className="nts-shared" />}
              </footer>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* ---------- The note sheet: take a note, or change, color, archive, share or delete one ---------- */

const changedOn = (iso) => { try { return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); } catch { return ''; } };

function NoteSheet({ note, onClose, onDone }) {
  const isNew = !note.id;
  const [form, setForm] = useState({ title: note.title || '', body: note.body || '', labels: (note.labels || []).join(', '), pinned: Boolean(note.pinned), shared: Boolean(note.shared), color: note.color || '' });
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
  const empty = !form.title.trim() && !form.body.trim();
  const submit = (e) => {
    e?.preventDefault();
    if (empty || busy) return;
    const fields = { title: form.title, body: form.body, labels: form.labels, pinned: form.pinned, shared: form.shared, color: form.color || null };
    if (isNew) send('POST', fields, 'Note saved.'); else send('PATCH', { id: note.id, ...fields }, 'Note saved.');
  };
  const paper = form.color || (isNew ? 'yellow' : paperOf(note));
  const status = isNew ? 'Lines starting “- [ ]” are checklist items.' : [note.updated_at && `Changed ${changedOn(note.updated_at)}`, note.archived && 'Archived', note.shared && 'Household can see it'].filter(Boolean).join(', ');

  return (
    <DetailSheet app="notes" title={isNew ? 'New note' : (note.title || 'Note')} status={status} label={isNew ? 'New note' : 'Edit note'} onClose={onClose}
      actions={(
        <div className="nts-sheet-actions">
          {!isNew && (sure
            ? <><button type="button" className="hs-btn quiet" onClick={() => setSure(false)}>Keep it</button><button type="button" className="hs-btn nts-danger" disabled={busy} onClick={() => send('DELETE', { id: note.id }, 'Note deleted.')}>Delete it</button></>
            : <>
              <button type="button" className="nts-delete" onClick={() => setSure(true)}><Trash weight="bold" aria-hidden="true" />Delete</button>
              <button type="button" className="hs-btn quiet" disabled={busy} onClick={() => send('PATCH', { id: note.id, archived: !note.archived }, note.archived ? 'Note restored.' : 'Note archived.')}><Archive weight="bold" aria-hidden="true" />{note.archived ? 'Restore' : 'Archive'}</button>
            </>)}
          {!sure && <button type="button" className="hs-btn" disabled={busy || empty} onClick={submit} title={empty ? 'Write a title or something in the note first' : undefined}>{busy ? 'Saving…' : 'Save'}</button>}
        </div>
      )}>
      <form className={`nts-form paper-${paper}`} onSubmit={submit}>
        <div className="nts-paper">
          <input className="nts-title" value={form.title} onChange={set('title')} placeholder="Title" maxLength={200} aria-label="Title" autoFocus={isNew} />
          <textarea value={form.body} onChange={set('body')} rows={8} maxLength={20000} placeholder="Write here…" aria-label="Note"
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) submit(e); }} />
        </div>
        <div className="nts-tools">
          <button type="button" className="nts-chip" onClick={() => setForm((f) => ({ ...f, body: toggleChecklist(f.body) }))}><ListChecks weight="bold" aria-hidden="true" />Checklist</button>
          <button type="button" className="nts-chip" aria-pressed={form.pinned} onClick={() => setForm((f) => ({ ...f, pinned: !f.pinned }))}><PushPin weight={form.pinned ? 'fill' : 'bold'} aria-hidden="true" />{form.pinned ? 'Pinned' : 'Pin to the top'}</button>
        </div>
        <fieldset className="nts-papers">
          <legend>Paper</legend>
          {PAPERS.map((p) => (
            <label key={p} className={`nts-swatch paper-${p}`} title={PAPER_NAMES[p]}>
              <input type="radio" name="paper" value={p} checked={paper === p} onChange={() => setForm((f) => ({ ...f, color: p }))} />
              <span className="hs-sr">{PAPER_NAMES[p]}</span>
              <Check weight="bold" aria-hidden="true" />
            </label>
          ))}
        </fieldset>
        <label className="nts-field">Labels<input value={form.labels} onChange={set('labels')} placeholder="farm, kitchen" aria-describedby="nts-labels-help" /></label>
        <small id="nts-labels-help" className="nts-help">Separate labels with commas.</small>
        <label className="nts-check"><input type="checkbox" checked={form.shared} onChange={set('shared')} />Household can see this note</label>
        {err && <p className="nts-err" role="alert">{err}</p>}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </DetailSheet>
  );
}
