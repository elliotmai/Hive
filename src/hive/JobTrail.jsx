import { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, ArrowCounterClockwise, ArrowRight, CaretRight, SunHorizon, Warning } from '@phosphor-icons/react';
import '@/styles/jobtrail.css';
import { LANES, STAGE_NAME, dropStatus, nextLane } from './jobsModel';
import { LIGHT_NAME, LIGHTS, STOP_LANES, TOKEN, fitColor, lightFor, monogram, nearestStop, rowSlots, shortName, trailGeom } from './jobTrailModel';
import { drawTrailScene } from './jobTrailScene';
import { DetailSheet, Module } from './shell';

/**
 * Job Search as a trail (the approved concept): Interested at the bottom,
 * Offer at the summit, each application a token on the trail. A token follows
 * your hand and lands on the nearest stop; every drag also has a button (the
 * arrow in a stop's list, the stepper in the dossier). Tapping a token opens
 * the dossier. The Finished drop zone only appears while you drag.
 */
export function JobTrail({ applications, fitOf, gapSet, headline, next, onOpen, onMove }) {
  const wrap = useRef(null);
  const canvas = useRef(null);
  const zone = useRef(null);
  const [size, setSize] = useState({ w: 360, h: 600 });
  const [light, setLight] = useState(() => lightFor());
  const [drag, setDrag] = useState(null); // { id, x, y, hot }
  const [lane, setLane] = useState(null); // a stop's list, open in the sheet
  const [intro, setIntro] = useState(true);
  const press = useRef(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return undefined;
    const measure = () => setSize({ w: Math.round(el.clientWidth), h: Math.round(el.clientHeight) });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { const t = setTimeout(() => setIntro(false), 2600); return () => clearTimeout(t); }, []);

  const g = useMemo(() => trailGeom(Math.max(280, size.w), Math.max(380, size.h)), [size]);
  useEffect(() => { if (canvas.current) drawTrailScene(canvas.current, g, light); }, [g, light]);

  const byLane = useMemo(() => {
    const m = Object.fromEntries(LANES.map((l) => [l.id, []]));
    for (const a of applications) (m[LANES.find((l) => l.stages.includes(a.status))?.id || 'interested']).push(a);
    for (const k of Object.keys(m)) m[k].sort((a, b) => Date.parse(b.updated_at || 0) - Date.parse(a.updated_at || 0));
    return m;
  }, [applications]);

  // Where every visible token sits, and what each stop shows.
  const layout = useMemo(() => STOP_LANES.map((id, i) => {
    const list = byLane[id];
    const r = rowSlots(list.length, g.stops[i], g);
    return { id, list, r, stop: g.stops[i] };
  }), [byLane, g]);

  const pos = (a) => {
    for (const s of layout) { const k = s.list.indexOf(a); if (k >= 0 && k < s.r.show) return s.r.at(k); }
    return null;
  };

  const rel = (e) => { const b = wrap.current.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; };
  const hotAt = (x, y) => {
    const zr = zone.current?.getBoundingClientRect();
    const b = wrap.current.getBoundingClientRect();
    if (zr && x + b.left > zr.left - 24 && x + b.left < zr.right + 24 && y + b.top > zr.top - 24 && y + b.top < zr.bottom + 24) return 'finished';
    const i = nearestStop(x, y, g);
    return i >= 0 ? STOP_LANES[i] : null;
  };
  const down = (e, a) => {
    if (e.button > 0) return;
    const p = pos(a); const m = rel(e);
    press.current = { id: a.id, sx: e.clientX, sy: e.clientY, ox: m.x - p.x, oy: m.y - p.y, go: false, pid: e.pointerId };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e) => {
    const s = press.current;
    if (!s || e.pointerId !== s.pid) return;
    if (!s.go) { if (Math.hypot(e.clientX - s.sx, e.clientY - s.sy) < 7) return; s.go = true; }
    const m = rel(e);
    setDrag({ id: s.id, x: m.x - s.ox, y: m.y - s.oy, px: m.x, py: m.y, hot: hotAt(m.x, m.y) });
  };
  const up = (e, a, cancel) => {
    const s = press.current;
    if (!s || e.pointerId !== s.pid) return;
    press.current = null;
    if (!s.go) return;
    const el = e.currentTarget;
    el.dataset.dragged = '1';
    setTimeout(() => { delete el.dataset.dragged; }, 60);
    const hot = cancel ? null : hotAt(rel(e).x, rel(e).y);
    setDrag(null);
    if (hot) onMove(a, dropStatus(a, hot), { undo: true });
  };

  const dragging = drag && applications.find((a) => a.id === drag.id);
  const finished = byLane.finished || [];
  const live = applications.length - finished.length;
  const opened = LANES.find((l) => l.id === lane);

  return (
    <div className={`jt${intro ? ' is-intro' : ''}${drag ? ' is-dragging' : ''}`} ref={wrap} style={{ '--tok': `${TOKEN}px` }}>
      <canvas ref={canvas} className="jt-sky" aria-hidden="true" style={{ width: g.W, height: g.H }} />
      <div className="jt-head">
        <b>{headline ?? `${live} in motion`}</b>
        {next && <span>{next}</span>}
      </div>
      <button type="button" className="jt-ib jt-light" onClick={() => setLight((l) => LIGHTS[(LIGHTS.indexOf(l) + 1) % LIGHTS.length])} aria-label={`Change the light. Now ${LIGHT_NAME[light]}`}>
        <SunHorizon weight="bold" aria-hidden="true" />
      </button>

      {layout.map((s, i) => {
        const l = LANES.find((x) => x.id === s.id);
        const hot = drag?.hot === s.id && !!dragging && dropStatus(dragging, s.id);
        return (
          <div key={s.id}>
            <button type="button" className={`jt-stop${hot ? ' is-hot' : ''}`} onClick={() => setLane(s.id)}
              style={{ transform: `translate(${s.r.pillX}px, ${s.stop.y - 17}px) translateX(-50%)` }}
              aria-label={`${l.name}, ${s.list.length} application${s.list.length === 1 ? '' : 's'}. Open the list`}>
              {l.name}<b>{s.list.length}</b><CaretRight weight="bold" aria-hidden="true" />
            </button>
            {s.list.slice(0, s.r.show).map((a, k) => {
              const p = s.r.at(k);
              const fit = fitOf(a);
              const isDrag = drag?.id === a.id;
              const gap = gapSet.has(a.company);
              return (
                <span key={a.id}>
                  <button type="button" className={`jt-tok${isDrag ? ' is-drag' : ''}`}
                    style={{ transform: isDrag ? `translate(${drag.x - TOKEN / 2}px, ${drag.y - TOKEN / 2}px) scale(1.12)` : `translate(${p.x - TOKEN / 2}px, ${p.y - TOKEN / 2}px)`, '--fit': fit ?? 0, '--fc': fitColor(fit), '--i': i * 4 + k }}
                    aria-label={`${a.title} at ${a.company}, ${STAGE_NAME[a.status]}${fit != null ? `, fit ${fit}` : ''}${gap ? ', portal not watched' : ''}. Open`}
                    onPointerDown={(e) => down(e, a)} onPointerMove={move} onPointerUp={(e) => up(e, a)} onPointerCancel={(e) => up(e, a, true)}
                    onClick={(e) => { if (e.currentTarget.dataset.dragged) return; onOpen(a.id); }}>
                    <span className="jt-in">{monogram(a.company)}</span>
                    {a.status === 'ready' && <span className="jt-tag">Ready</span>}
                    {gap && <span className="jt-al"><Warning weight="fill" aria-hidden="true" /></span>}
                  </button>
                  {g.names && !drag && <span className="jt-nm" aria-hidden="true" style={{ transform: `translate(${p.x - 26}px, ${p.y + 27}px)` }}>{shortName(a.company)}</span>}
                </span>
              );
            })}
            {s.r.more > 0 && (
              <button type="button" className="jt-tok is-more" onClick={() => setLane(s.id)} aria-label={`${s.r.more} more in ${l.name}. Open the list`}
                style={{ transform: `translate(${s.r.at(s.r.show).x - TOKEN / 2}px, ${s.r.at(s.r.show).y - TOKEN / 2}px)` }}>
                <span className="jt-in">+{s.r.more}</span>
              </button>
            )}
          </div>
        );
      })}

      {drag && dragging && (
        <span className="jt-say" style={{ transform: `translate(${Math.max(8, Math.min(g.W - 190, drag.px - 60))}px, ${drag.y - 74}px)` }}>
          {dragging.company}{drag.hot ? ` to ${LANES.find((l) => l.id === drag.hot).name}` : ''}
        </span>
      )}
      <div ref={zone} className={`jt-finish${drag ? ' is-on' : ''}${drag?.hot === 'finished' ? ' is-hot' : ''}`} aria-hidden="true"><Archive weight="bold" />Drop to finish it</div>
      <button type="button" className="jt-fin" onClick={() => setLane('finished')}><Archive weight="bold" aria-hidden="true" />Finished<b>{finished.length}</b></button>

      {opened && (
        <DetailSheet app="jobs" title={opened.name} status={`${byLane[opened.id].length} application${byLane[opened.id].length === 1 ? '' : 's'}`} onClose={() => setLane(null)}>
          <Module title={opened.id === 'finished' ? 'Rejected and withdrawn' : 'Newest first'}>
            {!byLane[opened.id].length && <p className="jt-empty">Nothing here yet.</p>}
            {byLane[opened.id].map((a) => {
              const nl = nextLane(a.status);
              const back = opened.id === 'finished';
              return (
                <div className="jt-lrow" key={a.id}>
                  <button type="button" className="jt-lopen" onClick={() => { setLane(null); onOpen(a.id); }}>
                    <span className="jt-lmono" style={{ '--fit': fitOf(a) ?? 0, '--fc': fitColor(fitOf(a)) }}><i>{monogram(a.company)}</i></span>
                    <span><b>{a.title}</b><small>{a.company}, {a.assumed_from ? 'assumed rejected' : STAGE_NAME[a.status].toLowerCase()}</small></span>
                  </button>
                  {(nl || back) && (
                    <button type="button" className="hs-btn quiet jt-lmove" onClick={() => onMove(a, dropStatus(a, back ? 'interested' : nl.id), { undo: true })}
                      aria-label={`${back ? 'Restore' : 'Move'} ${a.title} at ${a.company} ${back ? 'to Interested' : `to ${nl.name}`}`}>
                      {back ? <ArrowCounterClockwise weight="bold" aria-hidden="true" /> : <ArrowRight weight="bold" aria-hidden="true" />}{back ? 'Restore' : nl.name}
                    </button>
                  )}
                </div>
              );
            })}
          </Module>
        </DetailSheet>
      )}
    </div>
  );
}
