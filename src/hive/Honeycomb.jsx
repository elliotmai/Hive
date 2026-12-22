import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Bell, CaretLeft, CornersOut, Minus, Plus } from '@phosphor-icons/react';
import { orbitWorld } from './orbitModel';
import { combLayout, boundsOf, cellState, glance, ageWords } from './hexModel';
import { lastStep } from './liveModel';
import { headline } from './brainHeadline';
import { ago } from './brainModel';
import { HomePanel, ProjectPanel, SessionPanel, Scrubber } from './OrbitPanels';

/**
 * Brain's honeycomb: every project is a cluster of glass cells, its own cell
 * in the middle and one cell per session round it. A cell that needs the
 * person glows coral. A working cell shows what its session is doing right
 * now, from the newest step in brain.stream: an action word, the step in
 * plain words and how long ago, and it goes quiet after five minutes with no
 * word. Drag, pinch or scroll to move (the buttons do the same); tap a
 * project to open it, tap a session for its full stream. The scrubber
 * replays the last 24 hours.
 */
const SQ3 = Math.sqrt(3);
const MAX_K = 120;
const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const ease = (t) => 1 - Math.pow(1 - t, 3);
const CAPTION = { needs: 'Needs you', held: 'On hold' };

export function Honeycomb({ data, me, now, waiting, held, onDone, onHold, lives, stream, filter = 'all' }) {
  const [atMin, setAtMin] = useState(0); // minutes before now; 0 is live
  const [beat, setBeat] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setBeat(Date.now()), 5000); return () => clearInterval(t); }, []);
  const clockNow = Math.max(now, beat); // ages tick every few seconds, not every 30
  const at = atMin ? clockNow - atMin * 60_000 : clockNow;
  const world = useMemo(() => orbitWorld(data.nodes, data.events, { now, at: atMin ? now - atMin * 60_000 : now, needs: waiting, edges: data.edges }), [data.nodes, data.events, data.edges, now, atMin, waiting]);

  // A cell keeps its place: projects and sessions are ordered by when this view first saw them.
  const seen = useRef({ p: new Map(), s: new Map() });
  const steady = useMemo(() => {
    const { p, s } = seen.current;
    for (const pr of world) { if (!p.has(pr.id)) p.set(pr.id, p.size); for (const x of pr.sessions) if (!s.has(x.id)) s.set(x.id, s.size); }
    return [...world].sort((a, b) => p.get(a.id) - p.get(b.id)).map((pr) => ({ ...pr, sessions: [...pr.sessions].sort((a, b) => s.get(a.id) - s.get(b.id)) }));
  }, [world]);
  const cells = useMemo(() => combLayout(steady), [steady]);
  const byId = useMemo(() => new Map(steady.map((p) => [p.id, p])), [steady]);
  const sessionOf = useMemo(() => new Map(steady.flatMap((p) => p.sessions.map((s) => [s.id, { s, p }]))), [steady]);
  const needIds = useMemo(() => new Set(waiting.flatMap((w) => (w.nodes ?? [w.node]).map((n) => n.id))), [waiting]);
  const heldIds = useMemo(() => new Set((held ?? []).flatMap((w) => (w.nodes ?? [w.node]).map((n) => n.id))), [held]);
  const liveOf = useMemo(() => new Map((lives ?? []).flatMap((l) => l.ids.map((id) => [id, l]))), [lives]);

  const [focus, setFocus] = useState(null);
  const [picked, setPicked] = useState(null);
  const [hot, setHot] = useState(null);
  const [tab, setTab] = useState('overview');
  const [deck, setDeck] = useState(0);
  const project = focus ? byId.get(focus) : null;
  const session = picked ? sessionOf.get(picked) ?? null : null;

  // What a session is doing right now: its newest stream step, else its newest report.
  const stepOf = (s) => {
    const l = !atMin && liveOf.get(s.id);
    const row = l ? lastStep(stream.rows, l.ids) : null;
    const fallback = s.last ? { text: (s.last.type !== 'prompt' && headline(s.last, { node: s.node, events: data.events })) || s.last.summary || s.last.type, when: s.last.at } : null;
    return { row: row && Date.parse(row.at) <= at ? row : null, fallback };
  };
  const lineOf = (s) => { const { row, fallback } = stepOf(s); return row ? { text: row.body, when: row.at } : fallback; };

  // ---- the sky: its size and the camera
  const wrap = useRef(null);
  const [box, setBox] = useState({ w: 600, h: 500 });
  useEffect(() => {
    const el = wrap.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => { const r = el.getBoundingClientRect(); setBox({ w: r.width, h: r.height }); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const room = { w: box.w, h: Math.max(120, box.h - 84) }; // the scrubber takes the bottom
  const cx = room.w / 2, cy = room.h / 2;
  const fitTo = (list, lo, hi) => {
    const b = boundsOf(list);
    const k = Math.min(room.w / (b.x1 - b.x0 + 1), room.h / (b.y1 - b.y0 + 1));
    return { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, k: Math.max(lo, Math.min(hi, k)) };
  };
  const fitAll = fitTo(cells, 4, MAX_K);
  // Open on the first cluster, close enough to read; "Fit" shows the whole comb.
  const start = () => (fitAll.k >= 30 || !steady.length ? fitAll : fitTo(cells.filter((c) => c.projectId === steady[0].id), 30, 56));
  const [cam, setCam] = useState(() => ({ x: 0, y: 0, k: 40 }));
  const camRef = useRef(cam);
  camRef.current = cam;
  const touched = useRef(false);
  const firstId = steady[0]?.id;
  useLayoutEffect(() => { if (!touched.current) setCam(start()); }, [box.w, box.h, firstId]); // eslint-disable-line react-hooks/exhaustive-deps
  const raf = useRef(0);
  const fly = (to, ms = 460) => {
    cancelAnimationFrame(raf.current);
    touched.current = true;
    const from = { ...camRef.current }, t0 = performance.now();
    if (!ms || reduced()) { setCam(to); return; }
    const step = (t) => {
      const u = Math.min(1, (t - t0) / ms), e = ease(u);
      setCam({ x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, k: from.k + (to.k - from.k) * e });
      if (u < 1) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  };
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  const clampK = (k) => Math.max(Math.min(fitAll.k, 12), Math.min(MAX_K, k));
  const zoomAt = (px, py, factor) => {
    const c = camRef.current, k = clampK(c.k * factor), f = k / c.k;
    const wx = c.x + (px - cx) / c.k, wy = c.y + (py - cy) / c.k;
    touched.current = true;
    setCam({ x: wx - (px - cx) / k, y: wy - (py - cy) / k, k });
    return f;
  };

  // ---- gestures: drag to pan, pinch or wheel to zoom
  const ptrs = useRef(new Map());
  const pinch = useRef(null);
  const moved = useRef(false);
  const down = (e) => {
    if (e.button > 0) return;
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved.current = false; cancelAnimationFrame(raf.current);
    if (ptrs.current.size === 2) { const [a, b] = [...ptrs.current.values()]; pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), k: camRef.current.k }; }
  };
  const move = (e) => {
    const prev = ptrs.current.get(e.pointerId);
    if (!prev) return;
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const c = camRef.current;
    if (ptrs.current.size === 2 && pinch.current) {
      const [a, b] = [...ptrs.current.values()];
      const k = clampK(pinch.current.k * Math.hypot(a.x - b.x, a.y - b.y) / pinch.current.d);
      moved.current = true; touched.current = true; setCam({ ...c, k }); return;
    }
    const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
    if (!moved.current && Math.abs(dx) + Math.abs(dy) > 3) { moved.current = true; wrap.current?.setPointerCapture?.(e.pointerId); }
    if (moved.current) { touched.current = true; setCam({ ...c, x: c.x - dx / c.k, y: c.y - dy / c.k }); }
  };
  const up = (e) => { ptrs.current.delete(e.pointerId); if (ptrs.current.size < 2) pinch.current = null; };
  useEffect(() => {
    const el = wrap.current;
    if (!el) return undefined;
    const wheel = (e) => { e.preventDefault(); const r = el.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0015)); };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });

  // ---- navigation
  const cellOf = (id) => cells.find((c) => c.id === id);
  const openProject = (id) => {
    if (!byId.has(id)) return;
    setFocus(id); setPicked(null); setTab('overview');
    fly(fitTo(cells.filter((c) => c.projectId === id), 30, 80));
  };
  const openSession = (id) => {
    const hit = sessionOf.get(id), c = cellOf(id);
    if (!hit || !c) return;
    setFocus(hit.p.id); setPicked(id);
    fly({ x: c.x, y: c.y, k: Math.max(camRef.current.k, 64) });
  };
  const home = () => { setFocus(null); setPicked(null); fly(fitAll.k >= 30 ? fitAll : start()); };
  const fit = () => { setFocus(null); setPicked(null); fly(fitAll); };
  const skyClick = () => { if (!moved.current && (focus || picked)) home(); };
  const [nextAsk, setNextAsk] = useState(0);
  const goNext = () => {
    if (!waiting.length) return;
    const item = waiting[nextAsk % waiting.length];
    setNextAsk(nextAsk + 1);
    const ids = new Set((item.nodes ?? [item.node]).map((n) => n.id));
    const hit = [...sessionOf.values()].find(({ s }) => ids.has(s.id) || s.subs.some((x) => ids.has(x.id)));
    if (hit) openSession(hit.s.id); else if (item.planet && byId.has(item.planet.id)) openProject(item.planet.id);
  };

  const shown = (state) => filter === 'all' || (filter === 'live' && state === 'work') || (filter === 'need' && state === 'needs');
  const R = cam.k, textOK = R >= 36;
  const nodes = [];
  for (const c of cells) {
    const sx = cx + (c.x - cam.x) * R, sy = cy + (c.y - cam.y) * R;
    if (sx < -2 * R || sx > room.w + 2 * R || sy < -2 * R || sy > room.h + 2 * R) continue;
    const place = { left: sx, top: sy, '--r': `${R}px`, width: SQ3 * R * 0.94, height: 2 * R * 0.94 };
    if (c.kind === 'project') {
      const p = byId.get(c.projectId);
      const asks = p.needs.length;
      const state = asks ? 'needs' : p.working ? 'work' : 'proj';
      nodes.push(
        <Cell key={c.id} id={c.id} place={place} state={state} proj dim={(focus && focus !== p.id) || (filter !== 'all' && !(filter === 'live' ? p.working : asks))} textOK={textOK} R={R}
          title={p.name} caption={asks ? `${asks} need${asks === 1 ? 's' : ''} you` : p.working ? `${p.working} working` : `${p.sessions.length + p.more} ${p.sessions.length + p.more === 1 ? 'session' : 'sessions'}`}
          color={p.color} label={`${p.name}: ${p.working} working${asks ? `, ${asks} need you` : ''}. Open the project.`}
          on={focus === p.id && !picked} onOpen={() => { if (!moved.current) openProject(p.id); }} />,
      );
    } else {
      const { s, p } = sessionOf.get(c.id);
      const state = atMin ? (s.state === 'working' ? 'work' : 'done') : cellState(s, needIds, heldIds);
      const { row, fallback } = state === 'work' ? stepOf(s) : {};
      const g = state === 'work' ? glance(row, fallback, at) : null;
      const caption = g ? `${g.quiet ? 'Quiet ' : ''}${ageWords(g.age)}`.trim() : CAPTION[state] ?? ago(s.last?.at ?? s.node.last_seen_at, clockNow);
      nodes.push(
        <Cell key={c.id} id={c.id} place={place} state={state} glance={g} dim={(focus && focus !== p.id) || !shown(state)} textOK={textOK} R={R}
          title={s.title} caption={caption} color={p.color} hot={hot === s.id} on={picked === s.id}
          label={`${s.title}, ${p.name}. ${g ? `${g.quiet ? 'Quiet' : 'Working'}: ${g.action}, ${g.text}, ${ageWords(g.age)}.` : CAPTION[state] ?? 'Finished.'} Open its steps.`}
          onOpen={() => { if (!moved.current) openSession(s.id); }} />,
      );
    }
  }

  return (
    <div className="ob">
      <div className="ob-sky hx-sky" ref={wrap} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onClick={skyClick}>
        <div className="hx-field" role="group" aria-label="Honeycomb of your projects and sessions">
          {nodes}
          {!cells.length && <p className="hx-none">Nothing ran in the last day. Cells appear here when a session reports.</p>}
        </div>
        <div className="ob-zoom">
          <button type="button" onClick={(e) => { e.stopPropagation(); zoomAt(cx, cy, 1.5); }} aria-label="Zoom in"><Plus size={20} weight="bold" aria-hidden="true" /></button>
          <button type="button" onClick={(e) => { e.stopPropagation(); zoomAt(cx, cy, 1 / 1.5); }} aria-label="Zoom out"><Minus size={20} weight="bold" aria-hidden="true" /></button>
          <button type="button" onClick={(e) => { e.stopPropagation(); fit(); }} aria-label="Show everything"><CornersOut size={20} weight="bold" aria-hidden="true" /></button>
          {!atMin && waiting.length > 0 && (
            <button type="button" className="hx-next" onClick={(e) => { e.stopPropagation(); goNext(); }}><Bell size={18} weight="bold" aria-hidden="true" />Next ask ({waiting.length})</button>
          )}
        </div>
        {(focus || picked) && <button type="button" className="ob-crumb" onClick={(e) => { e.stopPropagation(); home(); }}><CaretLeft size={16} weight="bold" aria-hidden="true" />All projects</button>}
        <Scrubber events={data.events} now={now} atMin={atMin} setAtMin={setAtMin} />
      </div>
      <aside className="ob-panel" aria-label="Details">
        {session ? (
          <SessionPanel hit={session} live={!atMin ? liveOf.get(session.s.id) : null} stream={stream} data={data} me={me} now={now}
            onBack={() => openProject(session.p.id)} onPick={openSession} />
        ) : project ? (
          <ProjectPanel p={project} data={data} now={now} tab={tab} setTab={setTab} onBack={home} onSession={openSession} onDone={onDone} onHold={onHold} />
        ) : (
          <HomePanel world={world} waiting={atMin ? [] : waiting} deck={deck} setDeck={setDeck} atMin={atMin} at={at} now={clockNow} nodes={data.nodes}
            lineOf={lineOf} onSession={openSession} onProject={openProject} onDone={onDone} onHold={onHold} onHot={setHot} />
        )}
      </aside>
    </div>
  );
}

/** One glass cell. A working cell shows its session's newest step; a new step ripples it. */
function Cell({ id, place, state, proj, glance: g, title, caption, color, label, dim, on, hot, textOK, R, onOpen }) {
  const key = g?.key;
  const prev = useRef(key);
  const [pulse, setPulse] = useState(0);
  useEffect(() => { if (prev.current !== key) { prev.current = key; if (key) setPulse((n) => n + 1); } }, [key]);
  const big = R >= 52;
  return (
    <>
      {(state === 'needs' || (state === 'work' && !g?.quiet)) && <span className={`hx-glow is-${state}`} style={{ left: place.left, top: place.top, '--r': place['--r'] }} aria-hidden="true" />}
      <button type="button" className={`hx hx-${state}${proj ? ' is-proj' : ''}${dim ? ' is-dim' : ''}${on ? ' is-on' : ''}${hot ? ' is-hot' : ''}${g?.quiet ? ' is-quiet' : ''}`} data-cell={id}
        style={{ left: place.left, top: place.top, width: place.width, height: place.height, '--r': place['--r'], '--tint': color }}
        aria-label={label} onClick={(e) => { e.stopPropagation(); onOpen(); }}>
        <span className="hx-rim" aria-hidden="true" />
        {pulse > 0 && <span key={pulse} className="hx-ripple" aria-hidden="true" />}
        {textOK ? (
          <span className="hx-in">
            {g ? (
              <>
                {big && <span className="hx-name">{title}</span>}
                <span className="hx-act"><i aria-hidden="true" />{g.action}</span>
                <span className="hx-step" key={g.key}>{g.text}</span>
                <span className="hx-age">{caption}</span>
              </>
            ) : (
              <>
                <span className="hx-title" style={title.length > 10 ? { fontSize: title.length > 14 ? '.78em' : '.88em' } : undefined}>{title}</span>
                <span className="hx-cap">{caption}</span>
              </>
            )}
          </span>
        ) : g ? <i className="hx-dot" aria-hidden="true" /> : null}
      </button>
      {proj && !textOK && !dim && <span className="hx-pin" style={{ left: place.left, top: place.top }} aria-hidden="true">{title}</span>}
    </>
  );
}
