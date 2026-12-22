import { useEffect, useRef } from 'react';
import { buildWorld, drawFrame } from './wrenCanvasArt';
import { hitRoom, homeCam, roomCam } from './wrenScene';

const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Wren's house on a canvas. The sky follows `hour`, the lights follow `at` (the room Wren is in), and when a `room` is
 * open the camera moves in on its window, in the part of the screen the sheet leaves free (`view.current.sheetTop`).
 * Drag sideways on the sky to change the hour (every drag also has buttons in the parent); tap a window to enter a room.
 */
export function WrenCanvas({ hour, at, asleep = false, paused = false, asks = 0, room = null, wide = false, view, onEnter, onEmpty, onScrub, label }) {
  const cv = useRef(null);
  const st = useRef({});
  st.current = { hour, at, asleep, paused, asks, room, wide, onEnter, onEmpty, onScrub };
  const ctl = useRef({ cam: null, raf: 0, size: { w: 0, h: 0, dpr: 1 }, drag: null });

  useEffect(() => {
    const c = cv.current, k = ctl.current;
    buildWorld();
    const target = () => {
      const s = st.current, { w, h } = k.size;
      return s.room ? roomCam({ room: s.room, vw: w, vh: h, wide: s.wide, sheetTop: view?.current?.sheetTop ?? h * 0.46 }) : homeCam({ vw: w, vh: h, wide: s.wide });
    };
    const frame = (ts) => {
      k.raf = 0;
      const dt = Math.min(0.05, (ts - (k.last || ts)) / 1000 || 0.016); k.last = ts;
      const t = target();
      if (!k.cam) k.cam = { ...t };
      let moving = false;
      const f = reduced() ? 1 : 1 - Math.pow(0.0009, dt);
      for (const key of ['k', 'wx', 'wy', 'rx', 'ry']) {
        const d = t[key] - k.cam[key];
        if (Math.abs(d) > (key === 'k' ? 0.0006 : 0.05)) { k.cam[key] += d * f; moving = true; } else k.cam[key] = t[key];
      }
      const s = st.current;
      drawFrame(c.getContext('2d'), { VW: k.size.w, VH: k.size.h, DPR: k.size.dpr, cam: k.cam, hour: s.hour, at: s.at, asleep: s.asleep, paused: s.paused, asks: s.asks, wide: s.wide });
      if (moving) need();
    };
    const need = () => { if (!k.raf) { k.last = 0; k.raf = requestAnimationFrame(frame); } };
    k.need = need;
    if (view) view.current.poke = need;
    const fit = () => {
      const r = c.parentElement.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      k.size = { w: Math.max(1, r.width), h: Math.max(1, r.height), dpr };
      c.width = k.size.w * dpr; c.height = k.size.h * dpr;
      if (k.cam) Object.assign(k.cam, target());
      need();
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(c.parentElement);
    document.fonts?.ready?.then(need);
    return () => { ro.disconnect(); cancelAnimationFrame(k.raf); k.raf = 0; };
  }, [view]);

  useEffect(() => { ctl.current.need?.(); }, [hour, at, asleep, paused, asks, room, wide]);

  const local = (e) => { const r = cv.current.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const down = (e) => { cv.current.setPointerCapture?.(e.pointerId); ctl.current.drag = { x: e.clientX, h: st.current.hour, moved: false }; };
  const move = (e) => {
    const d = ctl.current.drag;
    if (d) {
      const dx = e.clientX - d.x;
      if (Math.abs(dx) > 6 || d.moved) { d.moved = true; if (!st.current.room) st.current.onScrub?.((((d.h - (dx / ctl.current.size.w) * 10) % 24) + 24) % 24); }
    } else if (ctl.current.cam) {
      const [x, y] = local(e);
      cv.current.style.cursor = hitRoom(ctl.current.cam, x, y) ? 'pointer' : 'default';
    }
  };
  const up = (e) => {
    const d = ctl.current.drag; ctl.current.drag = null;
    if (!d || d.moved || !ctl.current.cam) return;
    const [x, y] = local(e);
    const id = hitRoom(ctl.current.cam, x, y);
    if (id) st.current.onEnter?.(id); else if (st.current.room) st.current.onEmpty?.();
  };
  const key = (e) => {
    if (st.current.room) return;
    if (e.key === 'ArrowLeft') st.current.onScrub?.(st.current.hour - 0.5);
    else if (e.key === 'ArrowRight') st.current.onScrub?.(st.current.hour + 0.5);
  };
  return <canvas ref={cv} className="wc-canvas" role="img" tabIndex={0} aria-label={label} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { ctl.current.drag = null; }} onKeyDown={key} />;
}
