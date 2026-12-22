import { useCallback, useEffect, useMemo, useRef } from 'react';
import { ArrowsOut, MagnifyingGlassMinus, MagnifyingGlassPlus } from '@phosphor-icons/react';
import { AIRPORTS } from './flightsAirports';
import { declutter, equalEarth, fitView, geoRings, greatCircle, panBy, splitAntimeridian, sunState, terminator, worldView, zoomAt, zoomLimits, WORLD } from './flightsMap';

/**
 * Flight Watch's world map: a quiet, night-flight chart drawn on one canvas.
 * Land and borders are Natural Earth 110m, Equal Earth projection, the day and
 * night line from the real clock. Fare arcs are thin, with a faint glow, so the
 * prices and airports lead. Pan by drag, pinch or arrow keys; zoom with the wheel,
 * pinch, the buttons or + and -; Fit shows every route. Tap a price or an airport
 * to open that chance. Ocean is graphite, not blue. Canvas only, no shadowBlur or
 * filters (they stall iPhone Safari); it draws on change and at most 30 times a second.
 */

const C = {
  ink: '#1b1917', land: '#2e2a25', border: 'rgba(236,228,214,0.16)', grid: 'rgba(236,228,214,0.05)',
  night: 'rgba(8,7,6,0.46)', line: 'rgba(236,228,214,0.16)', bone: '#ece4d6', verm: '#e5573b', verd: '#6fb39b', clay: '#d9a08f', well: 'rgba(22,20,18,0.94)',
};
const SHIFTS = [0, -360, 360];
const AP_XY = AIRPORTS.map(([code, city, lat, lon]) => ({ code, city, lat, lon, ...equalEarth(lat, lon) }));
const FRAME_MS = 33;
let LAND_PATH = null;
let BORDER_PATH = null;

/** Land and borders as Path2D in world units, built once. */
function worldPaths() {
  if (LAND_PATH) return { land: LAND_PATH, border: BORDER_PATH };
  const rings = geoRings();
  const make = (list) => {
    const p = new Path2D();
    for (const ring of list) {
      ring.forEach((pt, i) => (i ? p.lineTo(pt.x, pt.y) : p.moveTo(pt.x, pt.y)));
      p.closePath();
    }
    return p;
  };
  LAND_PATH = make(rings.land);
  BORDER_PATH = make(rings.borders);
  return { land: LAND_PATH, border: BORDER_PATH };
}

/**
 * Routes in, drawn-ready geometry out: each route's great-circle arc in world units,
 * cut at the antimeridian, for each copy of the world (so an arc across the Pacific reads at either edge).
 */
function geometryOf(routes) {
  return routes.map((r) => {
    const segs = splitAntimeridian(greatCircle({ lat: r.o.lat, lon: r.o.lon }, { lat: r.d.lat, lon: r.d.lon }, 72));
    return { ...r, shifts: SHIFTS.map((dx) => segs.map((seg) => seg.map(([la, lo]) => equalEarth(la, lo + dx)))) };
  });
}

export function FlightMap({ routes, focus, onPick, describedBy }) {
  const wrap = useRef(null);
  const canvas = useRef(null);
  const st = useRef({ view: null, size: null, pointers: new Map(), moved: 0, last: null, hits: [], dirty: true, raf: 0, last_paint: -Infinity, sun: sunState(Date.now()), fitKey: '' });
  const geom = useMemo(() => geometryOf(routes), [routes]);
  const fitKey = useMemo(() => routes.map((r) => r.id).join('|'), [routes]);
  const focusRef = useRef(focus);
  focusRef.current = focus;
  const geomRef = useRef(geom);
  geomRef.current = geom;

  const schedule = useCallback(() => {
    const s = st.current;
    s.dirty = true;
    if (s.raf) return;
    s.raf = requestAnimationFrame(function tick(t) {
      const cur = st.current;
      cur.raf = 0;
      if (!cur.dirty) return;
      if (t - cur.last_paint < FRAME_MS) { cur.raf = requestAnimationFrame(tick); return; }
      cur.dirty = false;
      cur.last_paint = t;
      paint();
    });
  }, []);

  const limits = useCallback(() => {
    const s = st.current;
    return zoomLimits(s.size.w, s.size.h);
  }, []);

  /** Keep the world on screen: no panning past the edges of the map. */
  const clampView = useCallback((v) => {
    const cx = Math.min(WORLD.hx, Math.max(-WORLD.hx, v.cx));
    const cy = Math.min(WORLD.hy, Math.max(-WORLD.hy, v.cy));
    return { ...v, cx, cy };
  }, []);

  const setView = useCallback((v) => {
    const s = st.current;
    s.view = clampView(v);
    schedule();
  }, [clampView, schedule]);

  const fitRoutes = useCallback(() => {
    const s = st.current;
    if (!s.size) return;
    const pts = geomRef.current.flatMap((r) => [equalEarth(r.o.lat, r.o.lon), equalEarth(r.d.lat, r.d.lon)]);
    const v = pts.length ? fitView(pts, s.size.w, s.size.h, 36) : worldView(s.size.w, s.size.h);
    const lim = limits();
    setView({ ...v, k: Math.min(lim.max, Math.max(lim.min, v.k)) });
  }, [limits, setView]);

  const centerOn = useCallback((id) => {
    const s = st.current;
    const r = geomRef.current.find((x) => x.id === id);
    if (!s.size || !s.view || !r) return;
    const a = equalEarth(r.o.lat, r.o.lon); const b = equalEarth(r.d.lat, r.d.lon);
    setView({ ...s.view, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 });
  }, [setView]);

  /* ----- painting ----- */
  function paint() {
    const s = st.current;
    const el = canvas.current;
    if (!el || !s.size || !s.view) return;
    const ctx = el.getContext('2d');
    const { w, h, dpr } = s.size;
    const v = s.view;
    const toS = (x, y) => ({ x: w / 2 + (x - v.cx) * v.k, y: h / 2 - (y - v.cy) * v.k });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = C.ink;
    ctx.fillRect(0, 0, el.width, el.height);

    // World, in world units: land, the night band, borders.
    const k = v.k * dpr;
    ctx.setTransform(k, 0, 0, -k, dpr * (w / 2) - dpr * v.cx * v.k, dpr * (h / 2) + dpr * v.cy * v.k);
    const paths = worldPaths();
    ctx.fillStyle = C.land;
    ctx.fill(paths.land);
    ctx.strokeStyle = C.border;
    ctx.lineWidth = 0.6 / v.k;
    ctx.stroke(paths.border);
    const sun = s.sun;
    ctx.fillStyle = C.night;
    for (const dx of SHIFTS) {
      ctx.beginPath();
      terminator(sun, dx).night.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.fill();
    }
    // The edge of the world: the projection's outline, so the map reads as a map on any screen.
    ctx.strokeStyle = 'rgba(236,228,214,0.14)';
    ctx.lineWidth = 0.8 / v.k;
    ctx.beginPath();
    for (let la = -90; la <= 90; la += 3) { const p = equalEarth(la, -180); if (la === -90) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y); }
    for (let la = 90; la >= -90; la -= 3) { const p = equalEarth(la, 180); ctx.lineTo(p.x, p.y); }
    ctx.closePath();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(217,160,143,0.42)';
    ctx.lineWidth = 0.9 / v.k;
    ctx.beginPath();
    terminator(sun, 0).line.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.stroke();

    // Screen, in CSS px: arcs, airports, price tags.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const fontFam = getComputedStyle(el).fontFamily || 'sans-serif';
    const inView = (p) => p.x > -40 && p.x < w + 40 && p.y > -40 && p.y < h + 40;
    const cur = focusRef.current;
    const arcs = geomRef.current;
    const hits = [];

    // Airports: dots for the whole directory, so the map reads as a map.
    ctx.fillStyle = 'rgba(236,228,214,0.34)';
    for (const dx of SHIFTS) {
      for (const a of AP_XY) {
        const w0 = dx === 0 ? a : equalEarth(a.lat, a.lon + dx);
        const p = toS(w0.x, w0.y);
        if (!inView(p)) continue;
        ctx.beginPath(); ctx.arc(p.x, p.y, 1.6, 0, Math.PI * 2); ctx.fill();
      }
    }

    // Arcs: a faint glow under a thin line. Under your top price: vermilion. Over it: clay, dashed. No price: dotted bone.
    for (const r of arcs) {
      const isCur = r.id === cur;
      const under = r.tone === 'under';
      for (const seg of r.shifts[0].concat(r.shifts[1], r.shifts[2])) {
        if (seg.length < 2) continue;
        const pts = seg.map((p) => toS(p.x, p.y));
        if (!pts.some(inView)) continue;
        ctx.beginPath();
        pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        if (isCur || under) { ctx.strokeStyle = isCur ? 'rgba(236,228,214,0.14)' : 'rgba(229,87,59,0.07)'; ctx.lineWidth = isCur ? 6 : 4; ctx.setLineDash([]); ctx.stroke(); }
        ctx.beginPath();
        pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        if (isCur) { ctx.strokeStyle = C.bone; ctx.lineWidth = 2; ctx.setLineDash([]); }
        else if (under) { ctx.strokeStyle = 'rgba(229,87,59,0.5)'; ctx.lineWidth = 1; ctx.setLineDash([]); }
        else if (r.tone === 'over') { ctx.strokeStyle = 'rgba(217,160,143,0.55)'; ctx.lineWidth = 1; ctx.setLineDash([4, 4]); }
        else { ctx.strokeStyle = 'rgba(236,228,214,0.3)'; ctx.lineWidth = 1; ctx.setLineDash([1, 3]); }
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // Labels: price tags on each route's middle, then airport codes at its ends. Declutter keeps what fits.
    const boxes = [];
    ctx.font = `700 12px ${fontFam}`;
    for (const r of arcs) {
      const pts0 = r.shifts[0].flat();
      const mid = pts0[Math.floor(pts0.length / 2)];
      if (!mid || r.price == null) continue;
      const p = toS(mid.x, mid.y);
      const text = `$${Math.round(r.price).toLocaleString('en-US')}`;
      const tw = ctx.measureText(text).width + 14;
      boxes.push({ kind: 'tag', id: r.id, text, x: p.x - tw / 2, y: p.y - 11, w: tw, h: 22, prio: r.id === cur ? 9 : 5 - Math.min(4, r.price / 1000), under: r.tone === 'under' });
    }
    const endpoints = new Map();
    for (const r of arcs) {
      for (const e of [r.o, r.d]) {
        if (endpoints.has(e.code)) continue;
        const w0 = equalEarth(e.lat, e.lon);
        const p = toS(w0.x, w0.y);
        endpoints.set(e.code, { code: e.code, id: r.id, x: p.x, y: p.y, prio: 2 });
      }
    }
    for (const e of endpoints.values()) {
      if (!inView(e)) continue;
      const tw = ctx.measureText(e.code).width + 6;
      boxes.push({ kind: 'code', id: e.id, text: e.code, x: e.x + 6, y: e.y - 16, w: tw, h: 14, prio: e.prio });
    }
    ctx.font = `700 12px ${fontFam}`;
    for (const i of declutter(boxes)) {
      const b = boxes[i];
      if (b.kind === 'tag') {
        ctx.fillStyle = C.well;
        roundRect(ctx, b.x, b.y, b.w, b.h, 6);
        ctx.fill();
        ctx.strokeStyle = b.under ? C.verd : C.line;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = C.bone;
        ctx.fillText(b.text, b.x + 7, b.y + 15);
      } else {
        ctx.fillStyle = 'rgba(27,25,23,0.82)';
        roundRect(ctx, b.x, b.y, b.w, b.h, 3);
        ctx.fill();
        ctx.fillStyle = C.bone;
        ctx.font = `700 11px ${fontFam}`;
        ctx.fillText(b.text, b.x + 3, b.y + 11);
        ctx.font = `700 12px ${fontFam}`;
      }
      hits.push({ x: b.x, y: b.y, w: b.w, h: b.h, id: b.id });
    }
    // Endpoint dots for tapping an airport.
    for (const e of endpoints.values()) if (inView(e)) hits.push({ x: e.x - 14, y: e.y - 14, w: 28, h: 28, id: e.id });
    s.hits = hits;
  }

  /* ----- sizing, clock and events ----- */
  useEffect(() => {
    const el = wrap.current;
    if (!el) return undefined;
    const s = st.current;
    const size = () => {
      const r = el.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(r.width)); const h = Math.max(1, Math.round(r.height));
      s.size = { w, h, dpr };
      canvas.current.width = Math.round(w * dpr);
      canvas.current.height = Math.round(h * dpr);
      if (!s.view) s.view = worldView(w, h);
      else s.view = { ...s.view, w, h };
      schedule();
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(el);
    const clock = setInterval(() => { s.sun = sunState(Date.now()); schedule(); }, 60000);
    return () => { ro.disconnect(); clearInterval(clock); if (s.raf) cancelAnimationFrame(s.raf); s.raf = 0; };
  }, [schedule]);

  useEffect(() => {
    if (st.current.fitKey === fitKey) return;
    st.current.fitKey = fitKey;
    if (geom.length) fitRoutes(); else if (st.current.size) setView(worldView(st.current.size.w, st.current.size.h));
  }, [fitKey, geom.length, fitRoutes, setView]);

  useEffect(() => { if (focus) centerOn(focus); }, [focus, centerOn]);

  useEffect(() => { schedule(); }, [geom, schedule]);

  /* ----- pointers, wheel, keys ----- */
  const localXY = (e) => { const r = canvas.current.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };

  const onPointerDown = (e) => {
    const s = st.current;
    canvas.current.setPointerCapture?.(e.pointerId);
    s.pointers.set(e.pointerId, localXY(e));
    if (s.pointers.size === 1) { s.moved = 0; s.last = localXY(e); }
  };
  const onPointerMove = (e) => {
    const s = st.current;
    if (!s.pointers.has(e.pointerId) || !s.view) return;
    const prev = s.pointers.get(e.pointerId);
    const p = localXY(e);
    s.pointers.set(e.pointerId, p);
    if (s.pointers.size === 1) {
      s.moved += Math.abs(p.x - prev.x) + Math.abs(p.y - prev.y);
      setView(panBy(s.view, p.x - prev.x, p.y - prev.y));
    } else if (s.pointers.size === 2) {
      const [a, b] = [...s.pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const before = s.pinch || dist;
      s.pinch = dist;
      s.moved += 20;
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const lim = limits();
      setView(zoomAt(s.view, mid, dist / Math.max(1, before), lim));
    }
  };
  const endPointer = (e, cancelled) => {
    const s = st.current;
    if (!s.pointers.has(e.pointerId)) return;
    const wasOne = s.pointers.size === 1;
    const at = localXY(e);
    s.pointers.delete(e.pointerId);
    if (s.pointers.size < 2) s.pinch = null;
    if (!cancelled && wasOne && s.moved < 6) {
      const hit = s.hits.find((b) => at.x >= b.x && at.x <= b.x + b.w && at.y >= b.y && at.y <= b.y + b.h);
      if (hit) onPick?.(hit.id);
    }
    if (!s.pointers.size) s.moved = 0;
  };

  useEffect(() => {
    const el = canvas.current;
    if (!el) return undefined;
    const onWheel = (e) => {
      e.preventDefault();
      const s = st.current;
      if (!s.view) return;
      const p = localXY(e);
      setView(zoomAt(s.view, p, e.deltaY < 0 ? 1.15 : 1 / 1.15, limits()));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [limits, setView]);

  const zoomBy = (f) => { const s = st.current; if (s.view && s.size) setView(zoomAt(s.view, { x: s.size.w / 2, y: s.size.h / 2 }, f, limits())); };
  const onKey = (e) => {
    const s = st.current;
    if (!s.view) return;
    const step = 40;
    const map = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (map[e.key]) { e.preventDefault(); setView(panBy(s.view, ...map[e.key])); }
    else if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomBy(1.25); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomBy(1 / 1.25); }
    else if (e.key === '0') { e.preventDefault(); fitRoutes(); }
  };

  const label = routes.length
    ? `Map of ${routes.length} ${routes.length === 1 ? 'chance' : 'chances'}, drawn as routes from home. Use the list for the details.`
    : 'Map of the world. Chances appear here as routes.';

  return (
    <div className="fl-map" ref={wrap}>
      <canvas
        ref={canvas}
        className="fl-canvas"
        role="application"
        aria-roledescription="map"
        aria-label={label}
        aria-describedby={describedBy}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => endPointer(e, false)}
        onPointerCancel={(e) => endPointer(e, true)}
        onPointerLeave={(e) => { if (e.pointerType === 'mouse') endPointer(e, true); }}
        onKeyDown={onKey}
      />
      <div className="fl-map-ctl" role="group" aria-label="Map view">
        <button type="button" onClick={() => zoomBy(1.25)} aria-label="Zoom in"><MagnifyingGlassPlus weight="bold" aria-hidden="true" /></button>
        <button type="button" onClick={() => zoomBy(1 / 1.25)} aria-label="Zoom out"><MagnifyingGlassMinus weight="bold" aria-hidden="true" /></button>
        <button type="button" onClick={fitRoutes} aria-label="Fit all routes"><ArrowsOut weight="bold" aria-hidden="true" /></button>
      </div>
    </div>
  );
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
