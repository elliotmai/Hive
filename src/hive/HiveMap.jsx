import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MagnifyingGlass, MagnifyingGlassMinus, MagnifyingGlassPlus } from '@phosphor-icons/react';
import { CATALOG, appLook } from '@/config/catalog';
import { Fallback, GLYPHS } from './glyphs';
import { placedApps } from './layout';
import { OPEN_AT, islandLine, islandName, islandSize, mapRegions, nudge, pinchScale } from './mapModel';
import { AskBar, ListSwitch, ShellButton, useListView } from './shell';
import { hello } from '@/lib/faceSwitch';
import '@/styles/shell.css';

const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const FLY_MS = 240; // matches --d-zoom
const SLOP = 8; // px a finger can move and still tap
const SHAPES = ['50% 46% 54% 48%', '46% 54% 48% 52% / 54% 46% 54% 46%', '54% 46% 50% 50% / 46% 54% 46% 54%', '48% 52% 56% 44%'];

/**
 * Hive's home on phones and laptops: a map of islands, one per app, in
 * regions (Household, Personal, Claude, Apps). Each island shows one live
 * line. Tap an island (or pinch into it) and it floods the screen as the app
 * opens; coming home, the map flies back out of it. Every gesture has a
 * button: islands are buttons, +/− zoom on laptops, and "List" shows the same
 * apps as plain rows.
 *
 * Fridge Board is only an island here; the fridge tablet keeps the icon home
 * (Home.jsx) unless someone picks the map in Settings.
 */
export const HiveMap = memo(function HiveMap({ layout, apps, sig, badges, now, active, onOpen, onSearch, greet }) {
  const list = useListView('home');
  const placed = useMemo(() => placedApps(layout), [layout]);
  const regions = useMemo(() => mapRegions(placed, (id) => apps.includes(id), apps), [placed, apps]);
  const custom = layout.custom;

  const date = now.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  const rows = regions.map((r) => ({ ...r, apps: r.apps.map((id) => ({ id, look: appLook(id, custom), line: islandLine(id, sig, badges), badge: badges?.[id] || 0 })) }));

  const view = useRef(null);
  const world = useRef(null);
  const [z, setZ] = useState({ s: 1, x: 0, y: 0 });
  const zr = useRef(z);
  zr.current = z;
  const [flying, setFlying] = useState(false);
  const fit = useRef(1); // the scale that shows the whole map; never zoom out past it
  const rest = () => clamp({ s: fit.current, x: 0, y: 0 });
  const [flood, setFlood] = useState(null); // { id, rect, c, on }
  const last = useRef(null); // the island the last app was opened from

  // Back home: fly out of the island the app came from.
  const wasActive = useRef(active);
  useLayoutEffect(() => {
    const back = active && !wasActive.current;
    wasActive.current = active;
    if (!active) return;
    setFlood(null);
    if (!back || !last.current || reduced() || list.on) { setZ(rest()); return; }
    const el = view.current?.querySelector(`[data-isle="${last.current}"] .hisle-blob`);
    const vp = view.current?.getBoundingClientRect();
    if (!el || !vp) return;
    const r = el.getBoundingClientRect();
    const p = { x: r.left + r.width / 2 - vp.left, y: r.top + r.height / 2 - vp.top };
    const r0 = rest();
    const s = r0.s * 2.4;
    setFlying(false);
    setZ({ s, x: p.x - (p.x - r0.x) * 2.4, y: p.y - (p.y - r0.y) * 2.4 });
    requestAnimationFrame(() => requestAnimationFrame(() => { setFlying(true); setZ(rest()); }));
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Fly into island `id` (its blob element `el`), then open the app. */
  const fly = (id, el) => {
    last.current = id;
    if (id === 'settings' || reduced() || !el) { onOpen(id); return; }
    const r = el.getBoundingClientRect();
    const c = appLook(id, custom).color;
    setFlood({ id, rect: r, c, on: false });
    const vp = view.current.getBoundingClientRect();
    const p = { x: r.left + r.width / 2 - vp.left, y: r.top + r.height / 2 - vp.top };
    const s = Math.max(zr.current.s, 1) * 1.6;
    setFlying(true);
    setZ({ s, x: p.x - (p.x - zr.current.x) * (s / zr.current.s), y: p.y - (p.y - zr.current.y) * (s / zr.current.s) });
    requestAnimationFrame(() => requestAnimationFrame(() => setFlood((f) => (f && f.id === id ? { ...f, on: true } : f))));
    setTimeout(() => onOpen(id), FLY_MS);
  };

  /** Zoom by `k` around a point in the viewport (keyboard, buttons, wheel). */
  const zoomAt = (k, p, animate) => {
    const cur = zr.current;
    const s = Math.min(3, Math.max(fit.current, cur.s * k));
    const at = p || (() => { const vp = view.current.getBoundingClientRect(); return { x: vp.width / 2, y: vp.height / 2 }; })();
    setFlying(!!animate);
    setZ(s === 1 ? { s: 1, x: 0, y: 0 } : clamp({ s, x: at.x - (at.x - cur.x) * (s / cur.s), y: at.y - (at.y - cur.y) * (s / cur.s) }));
  };
  /** Keep the map on screen: centered when it's smaller than the screen, edges never pulled inside it. */
  const clamp = (t) => {
    const vp = view.current, w = world.current;
    if (!vp || !w) return t;
    const fit1 = (size, scaled, v) => (scaled <= size ? (size - scaled) / 2 : Math.min(0, Math.max(size - scaled, v)));
    return { s: t.s, x: fit1(vp.clientWidth, w.offsetWidth * t.s, t.x), y: fit1(vp.clientHeight, w.offsetHeight * t.s, t.y) };
  };

  // Pinch and pan with pointers (touch, pen, trackpad drag when zoomed).
  const pts = useRef(new Map());
  const gest = useRef(null);
  const moved = useRef(false);
  const local = (e) => { const vp = view.current.getBoundingClientRect(); return { x: e.clientX - vp.left, y: e.clientY - vp.top }; };
  const onDown = (e) => {
    pts.current.set(e.pointerId, local(e));
    if (pts.current.size === 1) { moved.current = false; gest.current = { kind: 'pan', start: local(e), from: zr.current }; }
    if (pts.current.size === 2) {
      const [a, b] = [...pts.current.values()];
      gest.current = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y), m0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, from: zr.current };
      moved.current = true;
      try { view.current.setPointerCapture(e.pointerId); } catch { /* ok */ }
    }
  };
  const onMove = (e) => {
    if (!pts.current.has(e.pointerId) || !gest.current) return;
    pts.current.set(e.pointerId, local(e));
    const g = gest.current;
    if (g.kind === 'pinch' && pts.current.size >= 2) {
      const [a, b] = [...pts.current.values()];
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const s = pinchScale(g.from.s, g.d0, Math.hypot(a.x - b.x, a.y - b.y), fit.current, 3);
      setFlying(false);
      setZ(clamp({ s, x: m.x - (g.m0.x - g.from.x) * (s / g.from.s), y: m.y - (g.m0.y - g.from.y) * (s / g.from.s) }));
    } else if (g.kind === 'pan') {
      const p = local(e);
      const dx = p.x - g.start.x, dy = p.y - g.start.y;
      if (!moved.current && Math.hypot(dx, dy) < SLOP) return;
      if (!moved.current) { moved.current = true; try { view.current.setPointerCapture(e.pointerId); } catch { /* ok */ } }
      if (canPan(g.from)) { setFlying(false); setZ(clamp({ ...g.from, x: g.from.x + dx, y: g.from.y + dy })); }
    }
  };
  const onUp = (e) => {
    const g = gest.current;
    const pinchAt = g?.kind === 'pinch' && pts.current.size >= 2
      ? (() => { const [a, b] = [...pts.current.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; })() : null;
    pts.current.delete(e.pointerId);
    if (pts.current.size > 0) { if (g?.kind === 'pinch') gest.current = null; return; }
    gest.current = null;
    if (g?.kind === 'pinch' && pinchAt) {
      if (zr.current.s >= OPEN_AT * fit.current) {
        const vp = view.current.getBoundingClientRect();
        const hit = document.elementFromPoint(vp.left + pinchAt.x, vp.top + pinchAt.y)?.closest?.('[data-isle]');
        if (hit) { fly(hit.dataset.isle, hit.querySelector('.hisle-blob')); return; }
      }
      if (zr.current.s < fit.current * 1.15) { setFlying(true); setZ(rest()); }
    }
  };
  // Clicks right after a drag or pinch are not taps.
  const onClickCapture = (e) => { if (moved.current) { e.stopPropagation(); e.preventDefault(); moved.current = false; } };

  /** Can the map be dragged at this zoom? Only when it is bigger than the screen. */
  const canPan = (t) => {
    const vp = view.current, w = world.current;
    return !!vp && !!w && (w.offsetWidth * t.s > vp.clientWidth + 1 || w.offsetHeight * t.s > vp.clientHeight + 1);
  };

  // Fit the whole map on screen (small phones scale it down a little), and again when the screen changes.
  useLayoutEffect(() => {
    const vp = view.current, w = world.current;
    if (!vp || !w) return undefined;
    const measure = () => {
      const f = Math.min(1, vp.clientHeight / Math.max(1, w.offsetHeight));
      const was = fit.current;
      fit.current = Math.max(0.85, f); // below this islands get too small to tap: the map pans instead
      if (zr.current.s <= was + 0.001 || zr.current.s < fit.current) setZ(rest());
      else setZ((t) => clamp(t));
    };
    measure();
    const ro = window.ResizeObserver ? new ResizeObserver(measure) : null;
    ro?.observe(vp); ro?.observe(w);
    return () => ro?.disconnect();
  }, [list.on, rows.length]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = view.current;
    if (!el) return undefined;
    const wheel = (e) => {
      e.preventDefault();
      if (e.ctrlKey) { zoomAt(Math.exp(-e.deltaY / 120), local(e), false); return; } // trackpad pinch arrives as ctrl+wheel
      const t = zr.current; // a plain wheel or two-finger scroll pans a zoomed-in map
      if (canPan(t)) { setFlying(false); setZ(clamp({ ...t, x: t.x - e.deltaX, y: t.y - e.deltaY })); }
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });


  return (
    <div className="hmap" data-home="map">
      <header className="hs-bar">
        <div className="hmap-brand">
          <h1>Hive</h1>
          <span>{greet?.name ? `${hello(now)}, ${greet.name} · ` : ''}{date}</span>
        </div>
        <div className="hs-actions">
          <ShellButton icon={MagnifyingGlass} label="Search Hive" onClick={onSearch} />
          <ListSwitch on={list.on} onChange={list.set} objectLabel="Map" />
        </div>
      </header>

      {list.on ? (
        <div className="hmap-viewport list">
          <div className="hmap-list">
            {rows.map((r) => (
              <section key={r.key} className="hs-module">
                <h2 className="hs-module-title">{r.name}</h2>
                <div className="hs-card">
                  {r.apps.map(({ id, look, line, badge }) => {
                    const Glyph = GLYPHS[look.glyph] ?? Fallback;
                    return (
                      <button key={id} type="button" className="hs-row" style={{ '--c': look.color }} onClick={() => { last.current = null; onOpen(id); }}>
                        <span className="hs-row-lead"><Glyph size={22} /></span>
                        <span className="hs-row-text"><b>{look.name}</b>{CATALOG[id]?.blurb && <small>{short(CATALOG[id].blurb)}</small>}</span>
                        {(line || badge > 0) && <span className="hs-row-trail">{line || badge}</span>}
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </div>
      ) : (
        <div className="hmap-viewport" ref={view} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onClickCapture={onClickCapture}>
          <div ref={world} className={`hmap-world ${flying ? 'flying' : ''}`} style={{ transform: `translate(${z.x}px, ${z.y}px) scale(${z.s})` }}
            onTransitionEnd={() => setFlying(false)}>
            {rows.map((r) => (
              <section key={r.key} className={`hmap-region ${r.key === 'apps' ? 'small' : ''}`} aria-label={r.name}>
                <h2>{r.name}</h2>
                <div className="hmap-isles">
                  {r.apps.map(({ id, look, line, badge }) => {
                    const Glyph = GLYPHS[look.glyph] ?? Fallback;
                    const n = nudge(id);
                    return (
                      <button key={id} type="button" className={`hisle ${flood?.id === id ? 'zoom-from' : ''}`} data-isle={id} data-size={r.key === 'apps' ? 0 : islandSize(id, line, badge)}
                        style={{ '--c': look.color, '--nx': `${n.x}px`, '--ny': `${n.y}px`, '--shape': SHAPES[n.shape] }}
                        aria-label={`${look.name}${line ? `, ${line}` : badge ? `, ${badge} waiting` : ''}`}
                        onClick={(e) => fly(id, e.currentTarget.querySelector('.hisle-blob'))}>
                        <span className="hisle-blob">
                          <Glyph />
                          {badge > 0 && !line && <span className="hisle-badge" aria-hidden="true">{badge > 99 ? '99+' : badge}</span>}
                        </span>
                        <span className="hisle-name">{islandName(id, look, custom)}</span>
                        <span className="hisle-line" aria-hidden="true">{line || ''}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
            <p className="hmap-hint" aria-hidden="true">Tap an island, or pinch into it</p>
          </div>
          <div className="hmap-zoombtns">
            <ShellButton icon={MagnifyingGlassPlus} label="Zoom in" onClick={() => zoomAt(1.4, null, true)} />
            <ShellButton icon={MagnifyingGlassMinus} label="Zoom out" onClick={() => zoomAt(1 / 1.4, null, true)} disabled={z.s <= fit.current + 0.001} why="Already showing the whole map" />
          </div>
        </div>
      )}

      <div className="hs-dock" style={{ '--app-base': '#2b2f5e' }}>
        <AskBar app="home" placeholder="Ask Hive anything" />
      </div>

      {flood && <Flood f={flood} />}
    </div>
  );
});

/** The island's color, growing from the island to fill the screen. */
function Flood({ f }) {
  const r = f.rect;
  const cover = (2 * Math.hypot(window.innerWidth, window.innerHeight)) / Math.max(r.width, 1);
  const dx = window.innerWidth / 2 - (r.left + r.width / 2);
  const dy = window.innerHeight / 2 - (r.top + r.height / 2);
  return (
    <div className="hmap-flood" aria-hidden="true"
      style={{ '--c': f.c, left: r.left, top: r.top, width: r.width, height: r.height, transform: f.on ? `translate(${dx}px, ${dy}px) scale(${cover})` : 'none' }} />
  );
}

/** The first sentence of a blurb, for the list's second line. */
function short(s) {
  const one = s.split(/(?<=\.)\s/)[0];
  return one.length > 80 ? `${one.slice(0, 77)}…` : one;
}
