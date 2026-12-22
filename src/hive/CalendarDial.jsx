import { useEffect, useMemo, useState } from 'react';
import { Rows, UsersThree, Warning } from '@phosphor-icons/react';
import { iso } from '@/lib/dates';
import { DaylightScene } from './daylight/DaylightScene';
import { accountsIn, colorOf, groupByDay, timeLabel, weekRange, weekStart } from './calendarModel';

/*
 * The Calendar's day as a daylight dial (the approved concept): the real sky
 * for the day with the 24-hour dial on it, noon at the top, each event an arc
 * in its account's ring. Under it, the week to step through and the day as a
 * plain list, so nothing here depends on hitting a thin arc (daylight/). Every gesture has a
 * button: swipe = Earlier / Later, tap the ring = the + button, drag the needle
 * = the -1h / Now / +1h buttons and the Hours switch.
 */

export function DayDial({ day, events, conflicts, today, canWrite, onOpen, onCreate, onPickDay, onStep, onHours, onFind, showFind, selected }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(t); }, []);
  const key = iso(day);
  const isToday = key === today;

  const week = useMemo(() => groupByDay(events, weekRange(weekStart(day)).days), [events, day]);
  const list = week.find((d) => d.key === key)?.events || [];
  const allDay = list.filter((e) => e.allDay);
  const timed = list.filter((e) => !e.allDay);
  const accountIds = useMemo(() => accountsIn(events).map((a) => a.id), [events]);

  return (
    <div className="cal-dialview">
      <div className="cal-dialcol">
        <DaylightScene day={day} events={list} accountIds={accountIds} isToday={isToday} now={now} canWrite={canWrite} selected={selected}
          onOpen={onOpen} onCreate={onCreate} onStep={onStep} />
        <p className="sr" aria-live="polite">{`${day.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}, ${timed.length} timed events${allDay.length ? `, ${allDay.length} all day` : ''}`}</p>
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
