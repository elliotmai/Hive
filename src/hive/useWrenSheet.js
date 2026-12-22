import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

const WIDE = '(min-width: 900px)';

/**
 * The room sheet over Wren's house. On a phone it is a bottom sheet with three stops (peek, half, full) that follows the
 * hand while dragging; on a laptop it is a panel on the right. The canvas reads `view.current.sheetTop` to keep the
 * zoomed window in the free part of the screen. `swipe.current(d)` is set by the caller to hop rooms (-1 or 1).
 */
export function useSheet(room, goRoom) {
  const rootRef = useRef(null);
  const el = useRef(null);
  const view = useRef({ sheetTop: 0, poke: null });
  const swipe = useRef(null);
  const lastRoom = useRef(null);
  if (room) lastRoom.current = room;
  const [wide, setWide] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(WIDE).matches);
  const [mode, setMode] = useState('half');
  const [H, setH] = useState(() => (typeof innerHeight === 'number' ? innerHeight : 800));

  useEffect(() => {
    const m = matchMedia(WIDE), on = () => setWide(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  useLayoutEffect(() => {
    const r = rootRef.current;
    if (!r) return undefined;
    const fit = () => setH(r.clientHeight || innerHeight);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(r);
    return () => ro.disconnect();
  }, []);

  const snaps = useMemo(() => ({ peek: H - 170, half: Math.round(H * 0.46), full: Math.round(H * 0.09) }), [H]);
  const place = useCallback((y, anim) => {
    const e = el.current;
    if (!e) return;
    view.current.sheetTop = y;
    if (wide) { e.style.transform = ''; e.style.transition = ''; e.style.removeProperty('--sy'); } else {
      e.style.transition = anim ? '' : 'none';
      e.style.transform = `translateY(${y}px)`;
      e.style.setProperty('--sy', `${Math.max(0, y)}px`);
    }
    view.current.poke?.();
  }, [wide]);

  // the attic's map wants the room; everything else opens at half
  const prev = useRef(null);
  useEffect(() => {
    if (room === 'attic') setMode('full');
    else if (room && prev.current === 'attic') setMode('half');
    prev.current = room;
  }, [room]);
  useEffect(() => { place(room ? snaps[mode] : H, true); }, [room, mode, snaps, H, wide, place]);

  const drag = useRef(null);
  const grab = {
    onPointerDown: (e) => {
      if (wide || e.target.closest('button')) return;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      drag.current = { y: e.clientY, x: e.clientX, top: view.current.sheetTop, t: performance.now(), moved: false, v: 0 };
    },
    onPointerMove: (e) => {
      const d = drag.current;
      if (!d) return;
      const dy = e.clientY - d.y;
      if (Math.abs(dy) > 3) d.moved = true;
      place(Math.max(snaps.full - 10, Math.min(H - 60, d.top + dy)), false);
      d.v = dy / Math.max(1, performance.now() - d.t);
    },
    onPointerUp: (e) => {
      const d = drag.current; drag.current = null;
      if (!d || !d.moved) return;
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (Math.abs(dx) > 70 && Math.abs(dy) < 30) { place(snaps[mode], true); swipe.current?.(dx < 0 ? 1 : -1); return; }
      const y = view.current.sheetTop + d.v * 180;
      if (view.current.sheetTop > snaps.peek + 50) { goRoom(null); return; }
      const next = Object.entries(snaps).sort((a, b) => Math.abs(a[1] - y) - Math.abs(b[1] - y))[0][0];
      setMode(next);
      place(snaps[next], true);
    },
    onPointerCancel: () => { drag.current = null; place(snaps[mode], true); },
  };
  const toggle = () => setMode((m) => (m === 'full' ? 'half' : 'full'));
  return { rootRef, el, view, wide, mode, toggle, grab, swipe, last: lastRoom.current };
}
