import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowCounterClockwise, CaretLeft, CaretRight, CornersOut, Minus, Plus } from '@phosphor-icons/react';
import { orbitWorld, placements, dayBuckets, projectTokens, projectDecisions, projectFacts, RINGS, DAY_MS } from './orbitModel';
import { lastStep } from './liveModel';
import { headline } from './brainHeadline';
import { ago, compact, label, linkFor } from './brainModel';
import { Log } from './Live';
import { SessionCard } from './SessionCard';

/**
 * Brain's orbit: every project as a planet round the brain, on three rings
 * (working now or needs you, heard from today, quiet). A project that needs
 * the person glows coral. Its sessions are moons; working ones pulse, and
 * close up they show what they are doing right now, with their subagents as
 * satellites. Drag, pinch or scroll to move (the buttons do the same), tap a
 * planet to fly into its project page, tap a moon for that session's full
 * stream. The scrubber replays the last 24 hours. Every report sends a comet
 * from its session to the brain.
 */
const R = [150, 255, 360];
const TILT = 0.82;
const MIN_ZOOM = 0.25, MAX_ZOOM = 6;
const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const ease = (t) => 1 - Math.pow(1 - t, 3);
const STEP_MIN = 10; // scrubber steps, in minutes

export function Orbit({ data, me, now, fresh, waiting, onDone, onHold, lives, stream, filter = 'all' }) {
  const [atMin, setAtMin] = useState(0); // minutes before now; 0 is live
  const at = atMin ? now - atMin * 60_000 : now;
  const world = useMemo(() => orbitWorld(data.nodes, data.events, { now, at, needs: waiting, edges: data.edges }), [data.nodes, data.events, data.edges, now, at, waiting]);
  const angles = useMemo(() => placements(world), [world]);
  const byId = useMemo(() => new Map(world.map((p) => [p.id, p])), [world]);
  const sessionOf = useMemo(() => new Map(world.flatMap((p) => p.sessions.map((s) => [s.id, { s, p }]))), [world]);
  const [focus, setFocus] = useState(null);
  const [picked, setPicked] = useState(null);
  const [hot, setHot] = useState(null);
  const [tab, setTab] = useState('overview');
  const [deck, setDeck] = useState(0);
  const project = focus ? byId.get(focus) : null;
  const session = picked ? sessionOf.get(picked) ?? null : null;

  // ---- the frame clock: redraw ~30 times a second while motion is allowed
  const [, setTick] = useState(0);
  const motion = useRef(!reduced());
  useEffect(() => {
    if (!motion.current) return undefined;
    let raf = 0, last = 0;
    const loop = (t) => { raf = requestAnimationFrame(loop); if (t - last > 33 && !document.hidden) { last = t; setTick(t); } };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  const time = motion.current ? performance.now() : 0;

  // ---- sky size and camera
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
  const fitK = Math.min(room.w / (2 * R[2] + 120), room.h / (2 * R[2] * TILT + 110));
  const cam = useRef(null);
  cam.current ??= { x: 0, y: 0, k: fitK };
  const flight = useRef(null);
  const fly = (x, y, k, ms = 480) => { flight.current = { from: { ...cam.current }, to: { x, y, k: clamp(k) }, t0: performance.now(), ms: motion.current ? ms : 0 }; setTick(performance.now()); };
  const clamp = (k) => Math.max(fitK * MIN_ZOOM * 2.4, Math.min(MAX_ZOOM, k));
  // A new size refits the whole orbit, unless the person is inside a project.
  useEffect(() => { if (!focus && !picked) cam.current = { x: 0, y: 0, k: fitK }; }, [fitK]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- positions this frame
  const planetPos = new Map();
  for (const p of world) {
    const a = (angles.get(p.id) ?? 0) + (focus ? 0 : time * 0.000012 * (3 - p.ring));
    planetPos.set(p.id, { x: Math.cos(a) * R[p.ring], y: Math.sin(a) * R[p.ring] * TILT });
  }
  const moonPos = new Map();
  const moonsOf = (p) => p.sessions.filter((s) => s.state !== 'done' || focus === p.id);
  for (const p of world) {
    const pos = planetPos.get(p.id);
    const near = focus === p.id;
    moonsOf(p).forEach((s, i) => {
      const r = near ? p.size + 26 + i * 22 : p.size + 12 + i * 8;
      const a = seedAngle(s.id) + (picked === s.id ? 0 : time * 0.00006 * (0.25 + (i % 4) * 0.07) * (near ? 0.5 : 1));
      moonPos.set(s.id, { x: pos.x + Math.cos(a) * r, y: pos.y + Math.sin(a) * r, r, a });
    });
  }

  // camera step: a flight in progress, else follow the picked moon
  if (flight.current) {
    const f = flight.current;
    const u = f.ms ? Math.min(1, (performance.now() - f.t0) / f.ms) : 1;
    const e = ease(u);
    cam.current = { x: f.from.x + (f.to.x - f.from.x) * e, y: f.from.y + (f.to.y - f.from.y) * e, k: f.from.k + (f.to.k - f.from.k) * e };
    if (u >= 1) flight.current = null;
  } else if (picked && moonPos.has(picked) && motion.current) {
    const m = moonPos.get(picked);
    cam.current = { ...cam.current, x: cam.current.x + (m.x - cam.current.x) * 0.08, y: cam.current.y + (m.y - cam.current.y) * 0.08 };
  }
  const { x: cx, y: cy, k } = cam.current;
  const inv = 1 / k, mr = 1 / Math.sqrt(k);

  // ---- comets: each fresh report flies from its moon (or planet) to the brain
  const comets = useRef([]);
  const seen = useRef(null);
  useEffect(() => {
    const first = !seen.current;
    seen.current ??= new Set();
    for (const e of fresh) {
      if (seen.current.has(e.id)) continue;
      seen.current.add(e.id);
      if (first || !motion.current) continue;
      const node = data.nodes.find((n) => n.id === e.node_id);
      const id = sessionOf.has(e.node_id) ? e.node_id : node?.parent_id;
      if (id && comets.current.length < 12) comets.current.push({ id, t0: performance.now() });
    }
  }, [fresh]); // eslint-disable-line react-hooks/exhaustive-deps
  comets.current = comets.current.filter((c) => performance.now() - c.t0 < 900);

  // ---- gestures
  const ptrs = useRef(new Map());
  const pinch = useRef(null);
  const moved = useRef(false);
  const svg = useRef(null);
  const down = (e) => {
    if (e.button > 0) return;
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved.current = false; flight.current = null;
    if (ptrs.current.size === 2) { const [a, b] = [...ptrs.current.values()]; pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), k: cam.current.k }; }
  };
  const move = (e) => {
    const prev = ptrs.current.get(e.pointerId);
    if (!prev) return;
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.current.size === 2 && pinch.current) {
      const [a, b] = [...ptrs.current.values()];
      cam.current = { ...cam.current, k: clamp(pinch.current.k * Math.hypot(a.x - b.x, a.y - b.y) / pinch.current.d) };
      moved.current = true; setTick(performance.now()); return;
    }
    const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
    if (Math.abs(dx) + Math.abs(dy) > 2 && !moved.current) { moved.current = true; svg.current?.setPointerCapture?.(e.pointerId); }
    if (moved.current) { cam.current = { ...cam.current, x: cam.current.x - dx / cam.current.k, y: cam.current.y - dy / cam.current.k }; setTick(performance.now()); }
  };
  const up = (e) => { ptrs.current.delete(e.pointerId); if (ptrs.current.size < 2) pinch.current = null; };
  useEffect(() => {
    const el = svg.current;
    if (!el) return undefined;
    const wheel = (e) => { e.preventDefault(); flight.current = null; cam.current = { ...cam.current, k: clamp(cam.current.k * Math.exp(-e.deltaY * 0.0015)) }; setTick(performance.now()); };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });

  // ---- navigation
  const sysK = (p) => Math.min(room.w, room.h) * 0.42 / (p.size + 26 + Math.max(1, p.sessions.length) * 22 + 30);
  const openProject = (id) => {
    const p = byId.get(id);
    if (!p) return;
    setFocus(id); setPicked(null); setTab('overview');
    const pos = planetPos.get(id);
    fly(pos.x, pos.y, sysK(p));
  };
  const openSession = (id) => {
    const hit = sessionOf.get(id);
    if (!hit) return;
    setFocus(hit.p.id); setPicked(id);
    const m = moonPos.get(id) ?? planetPos.get(hit.p.id);
    fly(m.x, m.y, sysK(hit.p) * 1.3);
  };
  const home = () => { setFocus(null); setPicked(null); fly(0, 0, fitK); };
  const skyClick = () => { if (!moved.current && (focus || picked)) home(); };

  // ---- what each moon is doing right now
  const liveOf = useMemo(() => new Map((lives ?? []).flatMap((l) => l.ids.map((id) => [id, l]))), [lives]);
  const lineOf = (s) => {
    const l = !atMin && liveOf.get(s.id);
    const step = l ? lastStep(stream.rows, l.ids) : null;
    if (step && Date.parse(step.at) <= at) return { text: step.body, when: step.at };
    if (!s.last) return null;
    return { text: (s.last.type !== 'prompt' && headline(s.last, { node: s.node, events: data.events })) || s.last.summary || s.last.type, when: s.last.at };
  };

  // ---- filters dim what is not asked for
  const shown = (p) => filter === 'all' || (filter === 'live' && p.working) || (filter === 'need' && p.needs.length);

  const sky = (
    <svg ref={svg} className="ob-svg" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onClick={skyClick} role="group" aria-label="Orbit of your projects and sessions">
      <defs>
        <radialGradient id="ob-glow"><stop offset="0" stopColor="#ff9a85" stopOpacity=".55" /><stop offset="1" stopColor="#ff9a85" stopOpacity="0" /></radialGradient>
        <radialGradient id="ob-mglow"><stop offset="0" stopColor="#6fe3b4" stopOpacity=".7" /><stop offset="1" stopColor="#6fe3b4" stopOpacity="0" /></radialGradient>
      </defs>
      <g transform={`translate(${box.w / 2 - cx * k} ${room.h / 2 - cy * k}) scale(${k})`}>
        {R.map((r, i) => (
          <g key={r}>
            <ellipse className="ob-ring" cx={0} cy={0} rx={r} ry={r * TILT} />
            <text className="ob-ringlbl" x={0} y={-r * TILT - 6 * inv} textAnchor="middle" fontSize={11 * inv}>{RINGS[i]}</text>
          </g>
        ))}
        <g className="ob-core">
          <circle r={34 * Math.min(1, inv)} fill="#fff" />
          <text textAnchor="middle" y={5} transform={`scale(${Math.min(1, inv * 1.2)})`}>Brain</text>
        </g>
        {world.map((p) => {
          const pos = planetPos.get(p.id);
          const dim = (focus && focus !== p.id) || !shown(p);
          const needs = p.needs.length;
          const near = focus === p.id;
          const pulse = motion.current ? 1 + 0.12 * Math.sin(time / 380) : 1;
          const sub = needs ? `${needs} need${needs > 1 ? '' : 's'} you` : p.working ? `${p.working} working` : '';
          return (
            <g key={p.id}>
              <g className={`ob-planet${dim ? ' is-dim' : ''}`} transform={`translate(${pos.x} ${pos.y})`} tabIndex={0} role="button"
                aria-label={`${p.name}: ${p.working} working${needs ? `, ${needs} need you` : ''}. Open the project.`}
                onClick={(e) => { e.stopPropagation(); if (!moved.current) openProject(p.id); }}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openProject(p.id); } }}
                onPointerEnter={() => setHot(p.id)} onPointerLeave={() => setHot(null)}>
                {needs > 0 && <><circle r={p.size * 2.3 * pulse} fill="url(#ob-glow)" /><circle className="ob-halo" r={p.size + 7} /></>}
                <circle r={p.size + 6} fill="transparent" />
                <circle r={p.size} fill={p.color} />
                <circle r={p.size} fill="none" stroke="rgb(0 0 0 / .2)" strokeWidth={2} />
                <g transform={`scale(${inv})`}>
                  <text className="ob-name" textAnchor="middle" y={p.size * k + 18}>{p.name}</text>
                  {sub && k > 0.55 && <text className={`ob-sub ${needs ? 'is-need' : 'is-live'}`} textAnchor="middle" y={p.size * k + 32}>{sub}</text>}
                  {needs > 0 && <g transform={`translate(${p.size * k * 0.72} ${-p.size * k * 0.72})`}><circle r={10} className="ob-badge" /><text className="ob-badge-n" textAnchor="middle" y={4}>{needs}</text></g>}
                </g>
              </g>
              {moonsOf(p).map((s, i) => {
                const m = moonPos.get(s.id);
                const on = picked === s.id;
                const rad = (near ? 9 : 6) * mr;
                const line = (near || on || hot === s.id) && s.state === 'working' ? lineOf(s) : null;
                return (
                  <g key={s.id}>
                    {near && <circle className="ob-moonring" cx={pos.x} cy={pos.y} r={m.r} />}
                    <g className={`ob-moon st-${s.state}${dim && !near ? ' is-dim' : ''}`} transform={`translate(${m.x} ${m.y})`} tabIndex={near || s.state !== 'done' ? 0 : -1} role="button"
                      aria-label={`${s.title}, ${s.state === 'working' ? 'working' : s.state === 'waiting' ? 'waiting on you' : 'finished'}. Open its steps.`}
                      onClick={(e) => { e.stopPropagation(); if (!moved.current) openSession(s.id); }}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openSession(s.id); } }}>
                      {s.state === 'working' && <circle r={rad * (2.4 + (motion.current ? 0.5 * Math.sin(time / 300 + i) : 0))} fill="url(#ob-mglow)" />}
                      <circle r={rad + 8 * inv} fill="transparent" />
                      <circle r={rad} className="ob-moon-body" stroke={on ? '#fff' : 'none'} strokeWidth={3 * inv} />
                      {near && s.subs.map((x, j) => { const sa = time * 0.002 + j * 3; return <circle key={x.id} cx={Math.cos(sa) * rad * 1.9} cy={Math.sin(sa) * rad * 1.9} r={rad * 0.3} className="ob-sat" />; })}
                      {(near || on || hot === s.id) && (
                        <g transform={`scale(${inv})`}>
                          <text className="ob-mname" x={rad * k + 8} y={4}>{trim(s.title, 34)}</text>
                          {line && <text className="ob-ticker" x={rad * k + 8} y={18}>{trim(line.text, 40)}</text>}
                        </g>
                      )}
                    </g>
                  </g>
                );
              })}
            </g>
          );
        })}
        {comets.current.map((c) => {
          const m = moonPos.get(c.id) ?? planetPos.get(sessionOf.get(c.id)?.p.id);
          if (!m) return null;
          const u = ease((performance.now() - c.t0) / 900);
          return <circle key={`${c.id}-${c.t0}`} className="ob-comet" cx={m.x * (1 - u)} cy={m.y * (1 - u)} r={4 * mr * (1 - u * 0.6)} opacity={1 - u * 0.5} />;
        })}
      </g>
    </svg>
  );

  return (
    <div className="ob">
      <div className="ob-sky" ref={wrap}>
        {sky}
        <div className="ob-zoom">
          <button type="button" onClick={() => fly(cx, cy, k * 1.5, 220)} aria-label="Zoom in"><Plus size={20} weight="bold" aria-hidden="true" /></button>
          <button type="button" onClick={() => fly(cx, cy, k / 1.5, 220)} aria-label="Zoom out"><Minus size={20} weight="bold" aria-hidden="true" /></button>
          <button type="button" onClick={home} aria-label="Show everything"><CornersOut size={20} weight="bold" aria-hidden="true" /></button>
        </div>
        {(focus || picked) && <button type="button" className="ob-crumb" onClick={home}><CaretLeft size={16} weight="bold" aria-hidden="true" />All projects</button>}
        <Scrubber events={data.events} now={now} atMin={atMin} setAtMin={setAtMin} />
      </div>
      <aside className="ob-panel" aria-label="Details">
        {session ? (
          <SessionPanel hit={session} live={!atMin ? liveOf.get(session.s.id) : null} stream={stream} data={data} me={me} now={now}
            onBack={() => openProject(session.p.id)} onPick={openSession} />
        ) : project ? (
          <ProjectPanel p={project} data={data} now={now} tab={tab} setTab={setTab} onBack={home} onSession={openSession} onDone={onDone} onHold={onHold} />
        ) : (
          <HomePanel world={world} waiting={atMin ? [] : waiting} deck={deck} setDeck={setDeck} atMin={atMin} at={at} now={now} nodes={data.nodes}
            lineOf={lineOf} onSession={openSession} onProject={openProject} onDone={onDone} onHold={onHold} onHot={setHot} />
        )}
      </aside>
    </div>
  );
}

const trim = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s));
function seedAngle(id) { let h = 7; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return (h % 6283) / 1000; }
const clock = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/* The last 24 hours: a bar per half hour, dragged (or arrow-keyed) to replay. */
function Scrubber({ events, now, atMin, setAtMin }) {
  const buckets = useMemo(() => dayBuckets(events, now), [events, now]);
  const peak = Math.max(1, ...buckets);
  const max = DAY_MS / 60_000;
  const v = max - atMin;
  return (
    <div className="ob-time">
      <span className="ob-when">{atMin ? clock(now - atMin * 60_000) : 'Now'}</span>
      <div className="ob-track">
        <div className="ob-hist" aria-hidden="true">
          {buckets.map((b, i) => <span key={i} className={(i + 1) * 30 <= v ? 'past' : ''} style={{ height: `${10 + (b / peak) * 90}%` }} />)}
        </div>
        <span className="ob-knob" style={{ left: `${(v / max) * 100}%` }} aria-hidden="true" />
        <input type="range" min={0} max={max} step={STEP_MIN} value={v} onChange={(e) => setAtMin(max - Number(e.target.value))}
          aria-label="Replay the last 24 hours" aria-valuetext={atMin ? `${clock(now - atMin * 60_000)}, ${ago(new Date(now - atMin * 60_000).toISOString(), now)} ago` : 'Now'} />
      </div>
      <button type="button" className="ob-golive" onClick={() => setAtMin(0)} disabled={!atMin}>
        {atMin ? <ArrowCounterClockwise size={16} weight="bold" aria-hidden="true" /> : null}Live
      </button>
    </div>
  );
}

const covers = (item) => item.nodes ?? [item.node];

/* One ask that waits on the person: open it, park it, or mark it done. */
function Ask({ item, nodes, now, onDone, onHold, count, onPrev, onNext, index }) {
  const [err, setErr] = useState(null);
  const [going, setGoing] = useState(false);
  const href = linkFor(item.node, nodes);
  const act = async (fn) => {
    setErr(null); setGoing(true);
    try { await fn(); } catch (e) { setErr(String(e.message || e)); setGoing(false); }
  };
  return (
    <div className={`ob-ask${going ? ' is-going' : ''}`}>
      {count > 0 && <span className="ob-pill is-need">{count} need{count > 1 ? '' : 's'} you</span>}
      <h3>{item.line || 'Waiting on you'}</h3>
      <p className="ob-meta">{item.planet ? label(item.planet) : 'Other work'} · {item.node.title} · {ago(item.at, now)} ago{item.stale ? ' · still open' : ''}</p>
      {err && <p className="ob-err" role="alert">{err}</p>}
      <div className="ob-acts">
        {href && <a className="hs-btn" href={href} target="_blank" rel="noreferrer">{item.node.kind === 'chat' ? 'Open the chat' : 'Open the thread'}</a>}
        <button type="button" className="hs-btn quiet" onClick={() => act(() => onHold(covers(item), true))}>Later</button>
        <button type="button" className="hs-btn quiet" onClick={() => act(() => onDone(covers(item)))}>Done</button>
      </div>
      {onNext && (
        <div className="ob-decknav">
          <button type="button" onClick={onPrev} aria-label="Previous ask"><CaretLeft size={16} weight="bold" aria-hidden="true" />Prev</button>
          <span>{index + 1} of {count}</span>
          <button type="button" onClick={onNext} aria-label="Next ask">Next<CaretRight size={16} weight="bold" aria-hidden="true" /></button>
        </div>
      )}
    </div>
  );
}

function HomePanel({ world, waiting, deck, setDeck, atMin, at, now, nodes, lineOf, onSession, onProject, onDone, onHold, onHot }) {
  const i = Math.min(deck, Math.max(0, waiting.length - 1));
  const lanes = world.flatMap((p) => p.sessions.filter((s) => s.state === 'working' || s.state === 'waiting').map((s) => ({ s, p })));
  const quiet = world.filter((p) => !p.working && !p.needs.length);
  return (
    <div className="ob-home">
      {atMin > 0 && <p className="ob-pill is-done">Replaying {clock(at)}</p>}
      {!atMin && (
        <>
          <h2 className="ob-sec">Waiting on you</h2>
          {waiting.length
            ? <Ask key={waiting[i].node.id} item={waiting[i]} nodes={nodes} now={now} onDone={onDone} onHold={onHold} count={waiting.length} index={i}
              onPrev={waiting.length > 1 ? () => setDeck((i - 1 + waiting.length) % waiting.length) : null}
              onNext={waiting.length > 1 ? () => setDeck((i + 1) % waiting.length) : null} />
            : <p className="ob-empty">Nothing is waiting on you. A project glows coral when one of its sessions hands you the next step.</p>}
        </>
      )}
      <h2 className="ob-sec">{atMin ? 'Working then' : 'Working now'} <span>({lanes.length})</span></h2>
      {lanes.length ? (
        <ul className="ob-lanes">
          {lanes.map(({ s, p }) => {
            const line = lineOf(s);
            return (
              <li key={s.id}>
                <button type="button" className="ob-lane" onClick={() => onSession(s.id)} onPointerEnter={() => onHot(s.id)} onPointerLeave={() => onHot(null)} onFocus={() => onHot(s.id)} onBlur={() => onHot(null)}>
                  <span className="ob-dot" style={{ background: p.color }} aria-hidden="true" />
                  <b>{s.title}</b>
                  <span className={`ob-pill ${s.state === 'waiting' ? 'is-need' : 'is-live'}`}>{s.state === 'waiting' ? 'needs you' : 'live'}</span>
                  <span className="ob-step">{line?.text ?? 'Working…'}</span>
                  <small>{p.name}{line ? ` · ${ago(line.when, now)}` : ''}</small>
                </button>
              </li>
            );
          })}
        </ul>
      ) : <p className="ob-empty">{atMin ? 'Nothing was running at that moment.' : 'No session is running. When one starts, it shows here a second later.'}</p>}
      {quiet.length > 0 && (
        <>
          <h2 className="ob-sec">Quiet projects</h2>
          <div className="ob-chips">{quiet.slice(0, 16).map((p) => <button type="button" key={p.id} onClick={() => onProject(p.id)}><span className="ob-dot" style={{ background: p.color }} aria-hidden="true" />{p.name}</button>)}</div>
        </>
      )}
    </div>
  );
}

const TABS = [{ key: 'overview', label: 'Overview' }, { key: 'sessions', label: 'Sessions' }, { key: 'decisions', label: 'Decisions' }, { key: 'knows', label: 'Knows' }];

function ProjectPanel({ p, data, now, tab, setTab, onBack, onSession, onDone, onHold }) {
  const tokens = useMemo(() => projectTokens(p, data.events, now), [p, data.events, now]);
  const decisions = useMemo(() => projectDecisions(p, data.events), [p, data.events]);
  const facts = useMemo(() => projectFacts(p, data.knowledge ?? []), [p, data.knowledge]);
  const peak = Math.max(1, ...tokens.map((t) => t.tokens));
  const rows = p.sessions.map((s) => (
    <li key={s.id}>
      <button type="button" className="ob-row" onClick={() => onSession(s.id)}>
        <span className={`ob-pill ${s.state === 'working' ? 'is-live' : s.state === 'waiting' ? 'is-need' : 'is-done'}`}>{s.state === 'working' ? 'Live' : s.state === 'waiting' ? 'Needs you' : 'Done'}</span>
        <span className="grow">{s.title}</span>
        <small>{ago(s.last?.at ?? s.node.last_seen_at, now)}</small>
      </button>
    </li>
  ));
  return (
    <div className="ob-project">
      <button type="button" className="ob-back" onClick={onBack}><CaretLeft size={16} weight="bold" aria-hidden="true" />All projects</button>
      <h2 className="ob-title">{p.name}</h2>
      <p className="ob-meta">{p.sessions.length + p.more} sessions today{p.working ? ` · ${p.working} working` : ''}{p.needs.length ? ` · ${p.needs.length} need you` : ''}</p>
      <div className="hs-tabs ob-tabs" role="tablist" aria-label="Project sections">
        {TABS.map((t) => <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={tab === t.key ? 'on' : ''} onClick={() => setTab(t.key)}>{t.label}</button>)}
      </div>
      {tab === 'overview' && (
        <>
          {p.needs.map((item) => <div className="ob-box" key={item.node.id}><Ask item={item} nodes={data.nodes} now={now} onDone={onDone} onHold={onHold} count={0} /></div>)}
          <div className="ob-box"><h3>Sessions ({p.sessions.length + p.more})</h3>{rows.length ? <ul className="ob-rows">{rows}</ul> : <p className="ob-empty">Nothing ran here in the last day.</p>}</div>
          <div className="ob-box">
            <h3>Tokens per day</h3>
            <div className="ob-tok" role="img" aria-label={`Tokens per day, last 7 days: ${tokens.map((t) => compact(t.tokens)).join(', ')}`}>
              {tokens.map((t) => <div key={t.day.toISOString()}><span style={{ height: `${Math.max(3, (t.tokens / peak) * 64)}px` }} title={`${compact(t.tokens)} tokens`} /><small>{t.day.toLocaleDateString(undefined, { weekday: 'short' })}</small></div>)}
            </div>
          </div>
          {decisions[0] && <div className="ob-box"><h3>Latest decision</h3><p>{decisions[0].summary}</p></div>}
        </>
      )}
      {tab === 'sessions' && (rows.length ? <ul className="ob-rows ob-box">{rows}</ul> : <p className="ob-empty">Nothing ran here in the last day.</p>)}
      {tab === 'decisions' && (decisions.length
        ? <ul className="ob-rows ob-box">{decisions.map((d) => <li key={d.id} className="ob-row"><span className="grow">{d.summary}</span><small>{ago(d.at, now)}</small></li>)}</ul>
        : <p className="ob-empty">No decisions recorded for this project in the last two weeks.</p>)}
      {tab === 'knows' && (facts.length
        ? facts.map((f) => <div key={f.id} className="ob-box"><h3>{f.title}</h3><p className="ob-fact">{String(f.body).slice(0, 600)}</p>{f.status === 'disputed' && <span className="ob-pill is-need">disputed</span>}</div>)
        : <p className="ob-empty">The brain has no facts filed under {p.name} yet. Everything it knows is under Knows.</p>)}
    </div>
  );
}

function SessionPanel({ hit, live, stream, data, me, now, onBack, onPick }) {
  const { s, p } = hit;
  if (live) {
    return (
      <div className="ob-session">
        <button type="button" className="ob-back" onClick={onBack}><CaretLeft size={16} weight="bold" aria-hidden="true" />{p.name}</button>
        <Log key={live.id} session={live} rows={stream.rows} stream={stream} now={now} pane="log" onBack={onBack} />
      </div>
    );
  }
  return (
    <div className="ob-session ob-card">
      <SessionCard node={s.node} planet={p.node} nodes={data.nodes} events={data.events} subs={s.subs} me={me} now={now} onPick={onPick} onBack={onBack} />
    </div>
  );
}
