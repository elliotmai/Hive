import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Archive, ArrowCounterClockwise, Broom, Check, ListChecks, MagnifyingGlass, MagnifyingGlassMinus, MagnifyingGlassPlus, Plus, PushPin, Sparkle, Trash, UsersThree, X } from '@phosphor-icons/react';
import '@/styles/notes.css';
import { callApi } from '@/data/api';
import { AppShell, DetailSheet, ShellButton, useListView } from './shell';
import { useSmartAdd } from './useSmartAdd';
import {
  NOTE_H, NOTE_W, PAPERS, bodyLines, boardSize, clampSpot, columnsFor, filterNotes, labelsIn, layoutBoard, noteFound,
  paperOf, parseNoteSmart, progressOf, sortNotes, tidyMoves, tiltOf, toggleChecklist, toggleLine,
} from './notesModel';

/**
 * Notes: your own notes and checklists, kept in Hive, on a pinboard
 * (docs/redesign-shell.md; mockup "Notes: pinboard"). Drag a note anywhere
 * (press and hold on a phone), pinch or use the zoom buttons, tidy the board
 * back into a grid. The list is one tap away: search, labels, the archive,
 * and quick add by typing. A note is private unless "Household can see this
 * note" is on; other people's shared notes are for looking
 * (netlify/functions/notes.mjs), and where you put them is kept on this
 * device only.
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
const SPOTS_KEY = 'hive.notes.spots'; // where you put household members' notes, on this device
const ZOOM_KEY = 'hive.notes.zoom';
const HINT_KEY = 'hive.notes.hinted'; // the "drag a note anywhere" line goes once you've moved one
const readJson = (k, d) => { try { return JSON.parse(store.get(k, 'null')) ?? d; } catch { return d; } };
const PAPER_NAMES = { yellow: 'Yellow', mint: 'Mint', coral: 'Coral', sky: 'Sky', lilac: 'Lilac' };
const ZOOMS = [0.5, 0.65, 0.8, 1, 1.25, 1.5];
const clampZoom = (z) => Math.min(ZOOMS.at(-1), Math.max(ZOOMS[0], z));

export function Notes({ onHome, signedIn }) {
  const [household, setHousehold] = useState(() => store.get(HOUSEHOLD_KEY, '1') !== '0');
  const [state, setState] = useState(() => { const c = readJson(CACHE_KEY, null); return c ? { loading: true, ...c } : { loading: true }; });
  const [query, setQuery] = useState('');
  const [label, setLabel] = useState('');
  const [archived, setArchived] = useState(false);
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
  const flip = () => setHousehold((v) => { store.set(HOUSEHOLD_KEY, v ? '0' : '1'); return !v; });
  const patchLocal = (id, patch) => setState((s) => ({ ...s, notes: (s.notes || []).map((n) => (n.id === id ? { ...n, ...patch } : n)) }));
  const save = async (n, patch) => {
    patchLocal(n.id, patch);
    const r = await callApi('/api/notes', { method: 'PATCH', body: { id: n.id, ...patch } });
    if (!live.current) return;
    if (!r.ok) { say(r.data?.error || 'Couldn’t save that. Try again.'); load(); }
  };
  const tick = (n, i) => save(n, { body: toggleLine(n.body, i) });

  // Where a note sits. Yours go to the server; household members' stay on this device.
  const [spots, setSpots] = useState(() => readJson(SPOTS_KEY, {}));
  const move = async (n, x, y) => {
    if (!n.mine) {
      setSpots((s) => { const next = { ...s, [n.id]: { x, y } }; store.set(SPOTS_KEY, JSON.stringify(next)); return next; });
      return;
    }
    patchLocal(n.id, { board_x: x, board_y: y });
    const r = await callApi('/api/notes', { method: 'PATCH', body: { id: n.id, x, y } });
    if (!live.current) return;
    if (!r.ok) { say(r.data?.error || 'Couldn’t move that note. Try again.'); load(); }
  };
  const sendMoves = async (moves) => {
    setState((s) => ({ ...s, notes: (s.notes || []).map((n) => { const m = moves.find((x) => x.id === n.id); return m ? { ...n, board_x: m.x, board_y: m.y } : n; }) }));
    const r = await callApi('/api/notes', { method: 'PATCH', body: { moves } });
    if (!live.current) return false;
    if (!r.ok) { say(r.data?.error || 'Couldn’t move the notes. Try again.'); load(); return false; }
    return true;
  };
  const onBoard = useMemo(() => all.filter((n) => !n.archived), [all]);
  const tidy = async () => {
    const { moves, undo } = tidyMoves(onBoard);
    const oldSpots = spots;
    setSpots({}); store.set(SPOTS_KEY, '{}');
    if (moves.length && !(await sendMoves(moves))) return;
    say('Board tidied.', async () => {
      say(null);
      setSpots(oldSpots); store.set(SPOTS_KEY, JSON.stringify(oldSpots));
      if (undo.length && (await sendMoves(undo))) say('Notes put back.');
    });
  };

  const openSearch = () => { list.set(true); setTimeout(() => searchRef.current?.focus(), 0); };
  const find = (text) => { setArchived(false); setLabel(''); setQuery(text); list.set(true); };

  return (
    <AppShell app="notes" onHome={onHome}
      list={{ ...list, objectLabel: 'Board' }}
      actions={(
        <>
          {!list.on && <ShellButton icon={MagnifyingGlass} label="Search notes" onClick={openSearch} disabled={!signedIn} why="Sign in to Hive first" />}
          <ShellButton icon={UsersThree} label={household ? 'Hide the household’s shared notes' : 'Show the household’s shared notes'} pressed={household} onClick={flip} disabled={!signedIn} why="Sign in to Hive first" />
        </>
      )}
      ask={{ placeholder: 'Find a note', onAsk: find }}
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
      {signedIn && !list.on && !(state.error && !all.length) && !(state.loading && !all.length) && (
        <Board notes={onBoard} spots={spots} onOpen={setEdit} onMove={move} onTick={tick} onTidy={tidy} onNew={() => setEdit({})} />
      )}
      {signedIn && list.on && (
        <NoteList all={all} loading={state.loading} error={state.error} query={query} setQuery={setQuery} label={label} setLabel={setLabel}
          archived={archived} setArchived={setArchived} onOpen={setEdit} onTick={tick} say={say} load={load} searchRef={searchRef} />
      )}
      {edit && <NoteSheet note={edit} onClose={() => setEdit(null)} onDone={(text) => { setEdit(null); say(text); load(); }} />}
    </AppShell>
  );
}

/* ---------- The pinboard ---------- */

const HOLD_MS = 260; // a finger has to rest this long on a note before it lifts (a quick swipe scrolls the board)
const SLOP = 6;

function Board({ notes, spots, onOpen, onMove, onTick, onTidy, onNew }) {
  const view = useRef(null);
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState(0);
  const [zoom, setZoom] = useState(() => clampZoom(Number(store.get(ZOOM_KEY, '1')) || 1));
  const [drag, setDrag] = useState(null); // { id, x, y }
  const [front, setFront] = useState([]); // ids most recently moved, last on top
  useLayoutEffect(() => {
    const el = view.current;
    if (!el) return undefined;
    const fit = () => { setWidth(el.clientWidth); setHeight(el.clientHeight); };
    fit();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const setZ = useCallback((z) => setZoom((cur) => { const v = clampZoom(typeof z === 'function' ? z(cur) : z); store.set(ZOOM_KEY, String(v)); return v; }), []);
  const columns = columnsFor(width / zoom);
  const items = useMemo(() => layoutBoard(notes, { columns, spots }), [notes, columns, spots]);
  const size = boardSize(items, { width: width / zoom, height: height / zoom });

  // Pinch (two fingers) and Ctrl/⌘ + wheel zoom the board; the zoom buttons do the same.
  useEffect(() => {
    const el = view.current;
    if (!el) return undefined;
    let pinch = null;
    const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const start = (e) => { if (e.touches.length === 2) pinch = { d: dist(e.touches), z: zoomRef.current }; };
    const moveT = (e) => { if (pinch && e.touches.length === 2) { e.preventDefault(); setZ(pinch.z * (dist(e.touches) / pinch.d)); } };
    const end = (e) => { if (e.touches.length < 2) pinch = null; };
    const wheel = (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); setZ((z) => z * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', moveT, { passive: false });
    el.addEventListener('touchend', end, { passive: true });
    el.addEventListener('wheel', wheel, { passive: false });
    return () => { el.removeEventListener('touchstart', start); el.removeEventListener('touchmove', moveT); el.removeEventListener('touchend', end); el.removeEventListener('wheel', wheel); };
  }, [setZ]);
  const [hinted, setHinted] = useState(() => store.get(HINT_KEY, '') === '1');
  const touchy = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  const drop = (n, x, y) => { if (!hinted) { setHinted(true); store.set(HINT_KEY, '1'); } const s = clampSpot(x, y); setFront((f) => [...f.filter((id) => id !== n.id), n.id]); onMove(n, s.x, s.y); };
  const step = (dir) => setZ((z) => (dir > 0 ? ZOOMS.find((v) => v > z + 0.001) ?? ZOOMS.at(-1) : [...ZOOMS].reverse().find((v) => v < z - 0.001) ?? ZOOMS[0]));

  return (
    <div className="ntb">
      <div className="ntb-tools" role="toolbar" aria-label="Board">
        <button type="button" onClick={() => step(-1)} disabled={zoom <= ZOOMS[0]} aria-label="Zoom out" title={zoom <= ZOOMS[0] ? 'Already as small as it goes' : 'Zoom out'}><MagnifyingGlassMinus weight="bold" aria-hidden="true" /></button>
        <button type="button" className="ntb-pct" onClick={() => setZ(1)} aria-label={`Zoom ${Math.round(zoom * 100)}%. Reset to 100%`}>{Math.round(zoom * 100)}%</button>
        <button type="button" onClick={() => step(1)} disabled={zoom >= ZOOMS.at(-1)} aria-label="Zoom in" title={zoom >= ZOOMS.at(-1) ? 'Already as big as it goes' : 'Zoom in'}><MagnifyingGlassPlus weight="bold" aria-hidden="true" /></button>
        <span className="ntb-sep" aria-hidden="true" />
        <button type="button" className="ntb-tidy" onClick={onTidy} disabled={!notes.length} title={notes.length ? 'Put every note back in a neat grid' : 'Nothing on the board yet'}><Broom weight="bold" aria-hidden="true" />Tidy</button>
      </div>
      {notes.length > 0 && !hinted && <p className="ntb-hint">Drag a note anywhere{touchy ? ' (hold it first)' : ''}. Pinch or use the buttons to zoom.</p>}
      <div className="ntb-view" ref={view}>
        {!notes.length ? (
          <div className="nts-empty ntb-empty">
            <h2>Your board is empty</h2>
            <p>Pin up anything you want to find again: a gate code, a packing list, a recipe idea.</p>
            <button type="button" className="hs-btn" onClick={onNew}><Plus weight="bold" aria-hidden="true" />New note</button>
          </div>
        ) : (
          <div className="ntb-size" style={{ width: size.w * zoom, height: size.h * zoom }}>
            <ul className="ntb-board" style={{ width: size.w, height: size.h, transform: `scale(${zoom})` }} aria-label="Notes board. Drag a note to move it, or focus it and use the arrow keys.">
              {items.map(({ note: n, x, y }) => {
                const d = drag?.id === n.id ? drag : null;
                const z = front.indexOf(n.id) + 2;
                return (
                  <Sticky key={n.id} n={n} x={d ? d.x : x} y={d ? d.y : y} z={d ? 999 : z} zoom={zoom} lifted={!!d}
                    onDrag={(nx, ny) => setDrag({ id: n.id, x: nx, y: ny })}
                    onDrop={(nx, ny) => { setDrag(null); drop(n, nx, ny); }}
                    onCancel={() => setDrag(null)}
                    onNudge={(dx, dy) => drop(n, x + dx, y + dy)}
                    onOpen={() => n.mine && onOpen(n)} onTick={(i) => onTick(n, i)} />
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

/** One sticky note: tap to open, drag to move (hold first on a phone), arrows to nudge, tick its checklist in place. */
function Sticky({ n, x, y, z, zoom, lifted, onDrag, onDrop, onCancel, onNudge, onOpen, onTick }) {
  const el = useRef(null);
  const g = useRef(null); // the gesture in progress
  const moved = useRef(false);
  const lines = bodyLines(n.body).filter((l) => l.box || l.text.trim());
  const shown = lines.slice(0, n.title ? 4 : 6);
  const more = lines.length - shown.length;
  const progress = progressOf(n.body);

  // While a finger is dragging, stop the page from scrolling under it.
  useEffect(() => {
    const node = el.current;
    const stop = (e) => { if (g.current?.dragging) e.preventDefault(); };
    node?.addEventListener('touchmove', stop, { passive: false });
    return () => node?.removeEventListener('touchmove', stop);
  }, []);

  const down = (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (e.target.closest('input, label')) return; // ticking a line isn't a drag
    moved.current = false;
    const s = { id: e.pointerId, sx: e.clientX, sy: e.clientY, x, y, dragging: false, touch: e.pointerType === 'touch', ready: e.pointerType !== 'touch' };
    if (s.touch) s.timer = setTimeout(() => { if (g.current === s) { s.ready = true; s.dragging = true; capture(s.id); onDrag(s.x, s.y); navigator.vibrate?.(8); } }, HOLD_MS);
    g.current = s;
  };
  // Capture only once a drag starts, so a plain tap still reaches the note's button.
  const capture = (id) => { try { el.current?.setPointerCapture?.(id); } catch { /* pointer already gone */ } };
  const mv = (e) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    const dx = (e.clientX - s.sx) / zoom, dy = (e.clientY - s.sy) / zoom;
    if (!s.dragging) {
      if (Math.hypot(dx, dy) * zoom < SLOP) return;
      if (!s.ready) { clearTimeout(s.timer); g.current = null; return; } // a quick swipe: let the board scroll
      s.dragging = true;
      capture(s.id);
    }
    moved.current = true;
    s.nx = s.x + dx; s.ny = s.y + dy;
    onDrag(s.nx, s.ny);
  };
  const up = (e) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    clearTimeout(s.timer);
    g.current = null;
    if (s.dragging && moved.current) onDrop(s.nx, s.ny);
    else if (s.dragging) onCancel();
  };
  const cancel = () => { const s = g.current; if (s) { clearTimeout(s.timer); g.current = null; if (s.dragging) onCancel(); } };
  const key = (e) => {
    const by = e.shiftKey ? 64 : 16;
    const d = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] }[e.key];
    if (!d) return;
    e.preventDefault();
    onNudge(d[0], d[1]);
  };

  const name = n.title || lines[0]?.text || 'note';
  return (
    <li ref={el} className={`stk paper-${paperOf(n)}${lifted ? ' is-lifted' : ''}${n.pinned ? ' is-pinned' : ''}${n.mine ? '' : ' is-theirs'}`}
      style={{ left: x, top: y, zIndex: z, width: NOTE_W, maxHeight: NOTE_H, '--tilt': `${tiltOf(n.id)}deg` }}
      onPointerDown={down} onPointerMove={mv} onPointerUp={up} onPointerCancel={cancel} onLostPointerCapture={cancel}>
      <button type="button" className="stk-open" onKeyDown={key}
        onClick={(e) => { if (moved.current) { e.preventDefault(); moved.current = false; return; } onOpen(); }}
        aria-label={n.mine ? `Open ${name}${n.pinned ? ', pinned' : ''}` : `${name}, shared by ${n.owner}. Only ${n.owner} can change it.`}
        aria-disabled={!n.mine || undefined} />
      {n.pinned ? <PushPin weight="fill" className="stk-pin" aria-hidden="true" /> : <i className="stk-tape" aria-hidden="true" />}
      {n.title && <h3>{n.title}</h3>}
      <div className="stk-body">
        {shown.map((l) => (l.box
          ? (
            <label key={l.i} className={`stk-line is-box${l.done ? ' is-done' : ''}`}>
              <input type="checkbox" checked={l.done} disabled={!n.mine} onChange={() => onTick(l.i)} /><span>{l.text}</span>
            </label>
          )
          : <p key={l.i}>{l.text}</p>))}
      </div>
      {(more > 0 || progress || !n.mine || n.shared || (n.labels || []).length > 0) && (
        <footer>
          {more > 0 && <small>+{more} more</small>}
          {progress && <small>{progress}</small>}
          {(n.labels || []).slice(0, 2).map((l) => <span key={l} className="stk-tag">#{l}</span>)}
          {!n.mine && <small className="stk-by">{n.owner}</small>}
          {n.mine && n.shared && <UsersThree weight="bold" aria-label="Household can see this" className="stk-shared" />}
        </footer>
      )}
    </li>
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
