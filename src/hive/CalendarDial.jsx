import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarPlus, ClockCountdown, Rows, UsersThree, Warning } from '@phosphor-icons/react';
import { iso } from '@/lib/dates';
import { LANES, angleOf, arcPath, centerOf, daylight, dialArcs, minuteAt, polar } from './calendarDial';
import { colorOf, groupByDay, minLabel, snap, spanLabel, timeLabel, weekRange, weekStart } from './calendarModel';

/*
 * The Calendar's day as a 24-hour dial (the redesign's "object"): midnight at
 * the top, the day running clockwise, each event an arc in its account's
 * color, the sun's hours as a band outside, and a dot for now. Under it, the
 * week to step through and the day as a plain list, so nothing here depends
 * on hitting a thin arc. Every gesture has a button: swipe = Earlier / Later,
 * tap the ring = the + button, drag in time = the Hours switch.
 */

const SIZE = 340;
const C = SIZE / 2;
const R_FACE = 138;
const LANE_W = 18;
const LANE_GAP = 3;
const R_OUT = 134; // outer edge of lane 0
const laneR = (lane) => { const r1 = R_OUT - lane * (LANE_W + LANE_GAP); return [r1 - LANE_W, r1]; };
const R_IN = laneR(LANES - 1)[0];
const SWIPE = 56; // px sideways that turns a press into a day step

const readHome = () => { try { const h = JSON.parse(localStorage.getItem('hive.home')); return Number.isFinite(h?.lat) ? h : null; } catch { return null; } };

export function DayDial({ day, events, conflicts, today, canWrite, onOpen, onCreate, onPickDay, onStep, onHours, onFind, showFind }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(t); }, []);
  const key = iso(day);
  const isToday = key === today;

  const arcs = useMemo(() => dialArcs(events, day), [events, day]);
  const center = useMemo(() => centerOf(events, day, now), [events, day, now]);
  const week = useMemo(() => groupByDay(events, weekRange(weekStart(day)).days), [events, day]);
  const list = week.find((d) => d.key === key)?.events || [];
  const allDay = list.filter((e) => e.allDay);
  const timed = list.filter((e) => !e.allDay);
  const sun = useMemo(() => { const h = readHome(); return h ? daylight(day, h.lat, h.lon) : null; }, [day]);
  const nowMin = now.getHours() * 60 + now.getMinutes();

  /* Swipe sideways on the dial for the next or previous day; a tap on the ring adds an event there. */
  const press = useRef(null);
  const svg = useRef(null);
  const down = (e) => { press.current = { x: e.clientX, y: e.clientY, swiped: false }; };
  const move = (e) => {
    const p = press.current;
    if (!p || p.swiped) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(dy) * 1.5) { p.swiped = true; onStep(dx < 0 ? 1 : -1); }
  };
  const ringTap = (e) => {
    if (press.current?.swiped || !canWrite) return;
    const box = svg.current.getBoundingClientRect();
    const scale = SIZE / box.width;
    const x = (e.clientX - box.left) * scale, y = (e.clientY - box.top) * scale;
    onCreate(day, snap(minuteAt(x, y, C, C), 30) % 1440);
  };

  const label = (e) => `${e.title}, ${spanLabel(e)}${e.mine ? '' : `, ${e.owner}’s`}${conflicts.has(e.key) ? ', double booked' : ''}`;
  const key2 = (e, fn) => (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); fn(e); } };

  return (
    <div className="cal-dialview">
      <div className="cal-dialcol">
        <div className="cal-dial" onPointerDown={down} onPointerMove={move} onPointerUp={() => setTimeout(() => { press.current = null; }, 0)}>
          <svg ref={svg} viewBox={`0 0 ${SIZE} ${SIZE}`} role="group" aria-label={`${day.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}, ${timed.length} timed events`}>
            {[0, 6, 12, 18].map((h) => {
              const [x, y] = polar(C, C, 160, angleOf(h * 60));
              return <text key={h} x={x} y={y + 4} className="cal-dial-hr" textAnchor="middle" aria-hidden="true">{h === 0 ? '12a' : h === 12 ? '12p' : h < 12 ? `${h}a` : `${h - 12}p`}</text>;
            })}
            <circle cx={C} cy={C} r={R_FACE} className="cal-dial-face" />
            {sun && <path d={arcPath(C, C, 146, 151, angleOf(sun.rise), angleOf(sun.set))} className="cal-dial-sun"><title>{`Daylight, about ${minLabel(sun.rise)} to ${minLabel(sun.set)}`}</title></path>}
            {Array.from({ length: 24 }, (_, h) => {
              const major = h % 6 === 0;
              const [x0, y0] = polar(C, C, major ? 136 : 139, angleOf(h * 60));
              const [x1, y1] = polar(C, C, 143, angleOf(h * 60));
              return <line key={h} x1={x0} y1={y0} x2={x1} y2={y1} className={`cal-dial-tick${major ? ' is-major' : ''}`} aria-hidden="true" />;
            })}
            {/* The ring you tap to add at that hour. */}
            <path d={arcPath(C, C, R_IN, R_OUT, 0, 359.9)} className={`cal-dial-track${canWrite ? ' is-tappable' : ''}`} onClick={ringTap} aria-hidden="true" />
            {isToday && <path d={arcPath(C, C, R_OUT - LANE_W, R_OUT, 0, Math.max(0.5, angleOf(nowMin)))} className="cal-dial-past" aria-hidden="true" />}
            {arcs.map((a) => {
              const [r0, r1] = laneR(a.lane);
              const e = a.event;
              return (
                <path key={`${e.key}:${a.start}`} d={arcPath(C, C, r0, r1, a.a0, a.a1)} style={{ '--ev': colorOf(e.color) }}
                  className={`cal-dial-ev${conflicts.has(e.key) ? ' is-clash' : ''}${isToday && a.end <= nowMin ? ' is-past' : ''}`}
                  role="button" tabIndex={0} aria-label={label(e)} onClick={(ev) => { ev.stopPropagation(); if (!press.current?.swiped) onOpen(e); }} onKeyDown={key2(e, onOpen)}>
                  <title>{label(e)}</title>
                </path>
              );
            })}
            {isToday && (() => {
              const [x, y] = polar(C, C, R_OUT + 8, angleOf(nowMin));
              const [x0, y0] = polar(C, C, R_IN - 4, angleOf(nowMin));
              return <g aria-hidden="true" className="cal-dial-now"><line x1={x0} y1={y0} x2={x} y2={y} /><circle cx={x} cy={y} r="7" /></g>;
            })()}
          </svg>
          <Center center={center} isToday={isToday} allDay={allDay.length} onOpen={onOpen} canWrite={canWrite} onAdd={() => onCreate(day, isToday ? Math.min(1410, snap(nowMin + 30, 30)) : 9 * 60)} />
        </div>

        <ol className="cal-week" aria-label="This week">
          {week.map((d) => {
            const colors = [...new Set(d.events.map((e) => e.color))].slice(0, 3);
            return (
              <li key={d.key}>
                <button type="button" aria-pressed={d.key === key} className={d.key === today ? 'is-today' : ''} onClick={() => onPickDay(d.date)}
                  aria-label={`${d.date.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}${d.key === today ? ', today' : ''}, ${d.events.length} events`}>
                  <i>{d.date.toLocaleDateString(undefined, { weekday: 'narrow' })}</i>
                  <b>{d.date.getDate()}</b>
                  <span className="cal-weekdots" aria-hidden="true">{colors.map((c) => <s key={c} style={{ background: colorOf(c) }} />)}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      <div className="cal-daylist">
        {list.length === 0 ? (
          <div className="cal-dayempty">
            <b>Nothing planned{isToday ? ' today' : ''}.</b>
            <p>{canWrite ? 'Tap the ring at an hour to add something then, or use the + button.' : 'Events from your linked calendars show here.'}</p>
          </div>
        ) : (
          <ul className="hs-card cal-rows" aria-label="Events this day">
            {[...allDay, ...timed].map((e) => (
              <li key={e.key}>
                <button type="button" className={`hs-row cal-row${isToday && !e.allDay && new Date(e.end) <= now ? ' is-past' : ''}`} style={{ '--ev': colorOf(e.color) }} onClick={() => onOpen(e)}>
                  <span className="cal-row-dot" aria-hidden="true" />
                  <span className="hs-row-text">
                    <b>{e.title}</b>
                    {(e.location || !e.mine || conflicts.has(e.key)) && (
                      <small>
                        {conflicts.has(e.key) && <span className="cal-clash"><Warning weight="bold" aria-hidden="true" />Double booked</span>}
                        {[e.location, e.mine ? '' : e.owner].filter(Boolean).join(' · ')}
                      </small>
                    )}
                  </span>
                  <time className="hs-row-trail">{e.allDay ? 'All day' : timeLabel(e)}</time>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="cal-daytools">
          <button type="button" className="hs-btn quiet" onClick={onHours}><Rows weight="bold" aria-hidden="true" />Hours, to drag events</button>
          {showFind && <button type="button" className="hs-btn quiet" onClick={onFind}><UsersThree weight="bold" aria-hidden="true" />Find a time we are all free</button>}
        </div>
      </div>
    </div>
  );
}

/** The middle of the dial: what is on now, what is next, or how the day looks. Tap it to open that event. */
function Center({ center, isToday, allDay, onOpen, canWrite, onAdd }) {
  const e = center.event;
  const lead = center.kind === 'now' ? 'Now'
    : center.kind === 'next' ? `Next, in ${center.in}`
    : center.kind === 'done' ? (center.count ? 'That’s all today' : 'Nothing today')
    : center.count ? `${center.count} ${center.count === 1 ? 'event' : 'events'}` : 'Nothing planned';
  const when = e ? (center.kind === 'now' ? `until ${timeLabel({ start: e.end })}` : timeLabel(e)) : '';
  const extra = allDay ? `+ ${allDay} all day` : '';
  if (!e) {
    return (
      <div className="cal-dialc">
        <small>{lead}</small>
        {canWrite && <button type="button" className="cal-dialc-add" onClick={onAdd}><CalendarPlus weight="bold" aria-hidden="true" />Add</button>}
        {extra && <small>{extra}</small>}
      </div>
    );
  }
  return (
    <button type="button" className={`cal-dialc is-btn${isToday ? '' : ' is-other'}`} onClick={() => onOpen(e)} style={{ '--ev': colorOf(e.color) }}>
      <small>{center.kind === 'now' && <ClockCountdown weight="bold" aria-hidden="true" />}{lead}</small>
      <b>{e.title}</b>
      <span>{when}</span>
      {extra && <small>{extra}</small>}
    </button>
  );
}
