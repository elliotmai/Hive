import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { X } from '@phosphor-icons/react';
import { CATALOG } from '@/config/catalog';
import '@/styles/shell.css';

const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const EXIT_MS = 200;
const CLOSE_DRAG = 96; // px dragged down on the handle that closes the sheet

/**
 * The rising detail sheet: how anything opens in every redesigned app (an
 * event, a task, a person, a place, a charge). Same parts everywhere: a
 * title, a status line, section tabs, then the app's modules as children.
 *
 * Close: the X, Escape, tapping the dimmed app behind it, or dragging the
 * handle down. Focus moves in on open and back to where it was on close.
 *
 *   <DetailSheet app="land" title="40 acres, Hill Country" status="$412,000 · listed 3 days ago"
 *     tabs={[{ key: 'fit', label: 'Fit' }, { key: 'facts', label: 'Facts' }]} tab={tab} onTab={setTab}
 *     actions={<button className="hs-btn">Save</button>} onClose={close}>…</DetailSheet>
 *
 * Render it only while open; it animates in on mount and out before onClose.
 */
export function DetailSheet({ app, title, status, tabs, tab, onTab, actions, onClose, children, label }) {
  const panel = useRef(null);
  const back = useRef(null);
  const [leaving, setLeaving] = useState(false);
  const [drag, setDrag] = useState(0);
  const start = useRef(null);
  const id = useId();
  const color = CATALOG[app]?.color;

  const close = () => {
    if (leaving) return;
    if (reduced()) { onClose(); return; }
    setLeaving(true);
    setTimeout(onClose, EXIT_MS);
  };
  const closeRef = useRef(close);
  closeRef.current = close;

  useLayoutEffect(() => {
    back.current = document.activeElement;
    panel.current?.focus({ preventScroll: true });
    return () => { try { back.current?.focus?.({ preventScroll: true }); } catch { /* gone */ } };
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeRef.current(); return; }
      if (e.key !== 'Tab' || !panel.current) return;
      const f = [...panel.current.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter((n) => !n.disabled && n.offsetParent !== null);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const down = (e) => { start.current = e.clientY; e.currentTarget.setPointerCapture?.(e.pointerId); };
  const move = (e) => { if (start.current != null) setDrag(Math.max(0, e.clientY - start.current)); };
  const up = () => {
    if (start.current == null) return;
    start.current = null;
    if (drag > CLOSE_DRAG) close(); else setDrag(0);
  };

  return (
    <div className={`hs-sheet-layer hive-layer ${leaving ? 'leaving' : ''}`} style={color ? { '--app-base': color } : undefined}>
      <div className="hs-scrim" onClick={close} aria-hidden="true" />
      <section ref={panel} className="hs-sheet" role="dialog" aria-modal="true" aria-labelledby={`${id}-t`} aria-label={label} tabIndex={-1}
        style={drag ? { transform: `translateY(${drag}px)`, transition: 'none' } : undefined}>
        <div className="hs-grab" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} aria-hidden="true"><i /></div>
        <header className="hs-sheet-head">
          <div className="hs-sheet-titles">
            <h2 id={`${id}-t`} className="hs-sheet-title">{title}</h2>
            {status && <p className="hs-sheet-status">{status}</p>}
          </div>
          <button type="button" className="hs-ib" onClick={close} aria-label="Close"><X size={20} weight="bold" aria-hidden="true" /></button>
        </header>
        {tabs?.length > 1 && (
          <div className="hs-tabs" role="tablist" aria-label="Sections">
            {tabs.map((t) => (
              <button key={t.key} type="button" role="tab" aria-selected={t.key === tab} className={t.key === tab ? 'on' : ''} onClick={() => onTab?.(t.key)}>{t.label}</button>
            ))}
          </div>
        )}
        <div className="hs-sheet-body" role={tabs?.length > 1 ? 'tabpanel' : undefined}>{children}</div>
        {actions && <footer className="hs-sheet-actions">{actions}</footer>}
      </section>
    </div>
  );
}

/** A block inside a sheet (or an app): an optional heading, then content on a card. */
export function Module({ title, children, flat }) {
  return (
    <section className="hs-module">
      {title && <h3 className="hs-module-title">{title}</h3>}
      <div className={flat ? 'hs-module-flat' : 'hs-card'}>{children}</div>
    </section>
  );
}

/** A 56px row for lists: leading tile, title and detail, trailing value. Pass onClick to make it a button. */
export function Row({ lead, title, detail, trail, onClick, done }) {
  const body = (
    <>
      {lead && <span className="hs-row-lead">{lead}</span>}
      <span className="hs-row-text"><b>{title}</b>{detail && <small>{detail}</small>}</span>
      {trail != null && <span className="hs-row-trail">{trail}</span>}
    </>
  );
  return onClick
    ? <button type="button" className={`hs-row ${done ? 'done' : ''}`} onClick={onClick}>{body}</button>
    : <div className={`hs-row ${done ? 'done' : ''}`}>{body}</div>;
}
