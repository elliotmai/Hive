import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CaretLeft, CaretRight } from '@phosphor-icons/react';
import { prefersReducedMotion } from './pager';
import { appPages } from './layout';

/**
 * A folder's apps, six to a page (FOLDER_PAGE). The pages are a native sideways
 * scroller that snaps, so a finger, a trackpad, Tab and a remote's arrows all
 * turn them (focusing an app on another page scrolls it into view); a mouse has
 * the dots, and the arrows too where there's room (`arrows`). One page: no controls.
 *
 * `grid` is the class that lays out a page, `cell` draws one app, `start` is an
 * app to open at, `label` names the folder, and `children` sits beside the dots.
 */
export function AppPages({ apps, grid, cell, start, badges = {}, label, arrows, children }) {
  const pages = appPages(apps);
  const many = pages.length > 1;
  const view = useRef(null);
  const at = useRef(Math.max(0, pages.findIndex((p) => p.includes(start))));
  const [page, setPage] = useState(at.current);
  const last = pages.length - 1;
  const now = Math.min(page, last);

  const goTo = (n) => {
    const el = view.current;
    el?.scrollTo({ left: n * el.clientWidth, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
  };
  const onScroll = () => {
    const el = view.current;
    if (!el.clientWidth) return;
    at.current = Math.round(el.scrollLeft / el.clientWidth);
    setPage(at.current);
  };

  // Keep the page in place when the width changes, or when Home comes back from behind an app.
  useLayoutEffect(() => {
    const el = view.current;
    let w = -1; // only the width matters: a taller folder (an app added) must not stop a page turn
    const hold = () => {
      if (el.clientWidth === w) return;
      w = el.clientWidth;
      if (w) el.scrollLeft = at.current * w;
    };
    hold();
    const ro = new ResizeObserver(hold);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // An app just added goes on the end: show it.
  const count = useRef(apps.length);
  useEffect(() => {
    if (apps.length > count.current) goTo(last);
    count.current = apps.length;
  }, [apps.length, last]);

  const waiting = (p) => p.some((id) => badges[id] > 0);
  const dots = pages.map((p, i) => <i key={i} className={`${i === now ? 'on' : ''}${waiting(p) ? ' lit' : ''}`} />);
  return (
    <>
      <div className={`app-pages${many ? ' many' : ''}`} ref={view} onScroll={onScroll}>
        {pages.map((p, i) => (
          <div className={grid} key={i} data-now={i === now || undefined} {...(many ? { role: 'group', 'aria-label': `${label}, page ${i + 1} of ${pages.length}` } : {})}>{p.map(cell)}</div>
        ))}
      </div>
      {(many || children) && (
        <div className="app-pages-nav">
          {children}
          {many && arrows && <button className="app-pages-turn" disabled={now === 0} onClick={() => goTo(now - 1)} aria-label="Previous page"><CaretLeft weight="bold" aria-hidden="true" /></button>}
          {many && (
            <button className="app-pages-dots" onClick={() => goTo(now === last ? 0 : now + 1)} aria-label={`${label}, page ${now + 1} of ${pages.length}. Show the next page`}>{dots}</button>
          )}
          {many && arrows && <button className="app-pages-turn" disabled={now === last} onClick={() => goTo(now + 1)} aria-label="Next page"><CaretRight weight="bold" aria-hidden="true" /></button>}
        </div>
      )}
    </>
  );
}
