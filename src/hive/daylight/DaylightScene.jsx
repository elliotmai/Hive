import { useEffect, useMemo, useRef, useState } from 'react';
import { CaretRight, Clock, CloudSun, MapPin, Minus, Moon, Plus, SunHorizon } from '@phosphor-icons/react';
import { iso } from '@/lib/dates';
import { snap } from '../calendarModel';
import { MOON_NAMES, moonAltAz, dayAstro, skyFor } from '../../lib/sky.js';
import { createScene } from './scene';
import { dialEvents } from './layout';
import { almanacDay, clockOf, homePlace } from './almanacData';

/*
 * The day as a sky: the real sun, moon and weather for the selected day with
 * the 24-hour dial on top (scene.js draws it). Drag the needle to scrub the
 * day, tap an arc to open the event, tap the ring to add one there. Every
 * gesture has a button: -1h / Now / +1h, the arrow keys on the dial, and the
 * + button in the Calendar's header. Sun, moon and weather details stay folded
 * away until you open them.
 */

const SWIPE = 56;
const clampMin = (m) => Math.max(0, Math.min(1439, m));

export function DaylightScene({ day, events, accountIds, isToday, now, canWrite, selected, onOpen, onCreate, onStep }) {
  const host = useRef(null), canvas = useRef(null), scene = useRef(null), press = useRef(null);
  const place = useMemo(() => homePlace(), []);
  const dayKey = iso(day);
  const [row, setRow] = useState(null);
  const [open, setOpen] = useState(false);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const [t, setT] = useState(isToday ? nowMin : 720);
  const [live, setLive] = useState(true);
  const evs = useMemo(() => dialEvents(events, day, accountIds), [events, day, accountIds]);

  useEffect(() => { // the needle follows the clock on today until the person moves it
    if (isToday && live) setT(nowMin); else if (!isToday) setT(720);
  }, [isToday, live, nowMin, dayKey]);
  useEffect(() => { setLive(true); }, [dayKey]);

  useEffect(() => { let on = true; setRow(null); almanacDay(place, dayKey).then((r) => { if (on) setRow(r); }); return () => { on = false; }; }, [place, dayKey]);

  useEffect(() => {
    scene.current = createScene(canvas.current);
    scene.current.start();
    return () => scene.current.stop();
  }, []);
  useEffect(() => {
    const el = host.current;
    const fit = () => {
      const w = el.clientWidth, R = Math.min(w / 2 - 8, 220);
      scene.current.layout({ width: w, height: Math.round(R * 2 + 64), ratio: window.devicePixelRatio || 1, cx: w / 2, cy: R + 18, R, horizonY: Math.round(R + 18 + R * 0.62) });
      el.style.height = `${Math.round(R * 2 + 64)}px`;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    scene.current.set({ dayKey, place, hourly: row?.hourly || null, evs, lanes: accountIds.length ? accountIds.slice(0, 4) : [0], isToday, nowMin, t, selEv: selected || null });
  }, [dayKey, place, row, evs, accountIds, isToday, nowMin, t, selected]);

  const at = (e) => { const r = canvas.current.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const down = (e) => {
    const [x, y] = at(e), h = scene.current.hit(x, y);
    press.current = { x: e.clientX, y: e.clientY, hit: h, swiped: false, drag: h?.type === 'handle' };
    if (press.current.drag) { canvas.current.setPointerCapture(e.pointerId); scene.current.set({ dragging: true }); setLive(false); }
  };
  const move = (e) => {
    const p = press.current;
    if (!p) return;
    if (p.drag) { const [x, y] = at(e); setT(clampMin(Math.round(scene.current.minuteAt(x, y)))); return; }
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    if (!p.swiped && Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(dy) * 1.5) { p.swiped = true; onStep(dx < 0 ? 1 : -1); }
  };
  const up = () => {
    const p = press.current;
    press.current = null;
    scene.current.set({ dragging: false });
    if (!p || p.drag || p.swiped || !p.hit) return;
    if (p.hit.type === 'event') { const ev = evs.find((x) => x.id === p.hit.id); if (ev) onOpen(ev.ref); } else if (p.hit.type === 'ring' && canWrite) onCreate(day, snap(p.hit.minute, 30) % 1440);
  };
  const key = (e) => {
    const step = e.shiftKey ? 60 : 5;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); setLive(false); setT((v) => clampMin(v + step)); }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); setLive(false); setT((v) => clampMin(v - step)); }
  };
  const nudge = (d) => { setLive(false); setT((v) => clampMin(v + d)); };
  const nowBtn = () => { setT(isToday ? nowMin : 720); setLive(true); };

  /* The folded-away details. */
  const sun = useMemo(() => skyFor(place, dayKey), [place, dayKey]);
  const moon = useMemo(() => moonAltAz(dayAstro(place, dayKey), 720), [place, dayKey]);
  const wx = row ? `${row.conditions || 'Weather'}${row.temp_hi != null ? ` · High ${row.temp_hi}° Low ${row.temp_lo}°` : ''}` : place.saved ? 'No saved weather for this day.' : `No saved weather for ${place.name} yet.`;

  return (
    <div className="cal-sky">
      <div className="cal-skyhost" ref={host}>
        <canvas ref={canvas} role="slider" tabIndex={0} aria-label="Time of day. Drag the needle, or use the arrow keys" aria-valuemin={0} aria-valuemax={1439} aria-valuenow={t}
          aria-valuetext={clockOf(t)} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key} />
      </div>
      <div className="cal-skytools" role="group" aria-label="Move the needle">
        <button type="button" onClick={() => nudge(-60)}><Minus weight="bold" aria-hidden="true" />1h</button>
        <button type="button" className="is-now" onClick={nowBtn}><Clock weight="bold" aria-hidden="true" />{isToday ? 'Now' : 'Noon'}</button>
        <button type="button" onClick={() => nudge(60)}><Plus weight="bold" aria-hidden="true" />1h</button>
      </div>
      <button type="button" className="cal-skymore" aria-expanded={open} aria-controls="cal-skyinfo" onClick={() => setOpen((v) => !v)}>
        <SunHorizon weight="bold" aria-hidden="true" /><span>Sun, moon and weather</span><CaretRight weight="bold" aria-hidden="true" className="cal-caret" />
      </button>
      {open && (
        <ul id="cal-skyinfo" className="cal-skyinfo">
          <li><MapPin weight="bold" aria-hidden="true" />{place.name}</li>
          <li><SunHorizon weight="bold" aria-hidden="true" />{clockOf(sun.sunrise)} to {clockOf(sun.sunset)}</li>
          <li><Moon weight="bold" aria-hidden="true" />{MOON_NAMES(moon.phase)}, {Math.round(moon.lit * 100)}% lit</li>
          <li><CloudSun weight="bold" aria-hidden="true" />{wx}</li>
        </ul>
      )}
    </div>
  );
}
