import { useEffect, useRef } from 'react';
import {
  ArrowsLeftRight, GearSix, House, Keyboard, MagnifyingGlass, SidebarSimple, SquareSplitHorizontal, UserCircle, X,
} from '@phosphor-icons/react';
import { CATALOG, appLook } from '@/config/catalog';
import { ALT, MOD, paneable, railOrder } from './deskModel';
import { AppIcon } from './Home';

/*
 * The laptop and desktop workspace: on a wide screen with a mouse, Hive gets a
 * sidebar of every app (badges live, open apps marked), search on Ctrl/⌘ K,
 * two apps side by side, and keyboard shortcuts. The fridge tablet and phones
 * never match (no fine pointer, or too narrow), so they keep the home screen
 * exactly as it was.
 */
function RailItem({ id, custom, badge, active, loaded, n, collapsed, canSplit, onOpen, onBeside }) {
  const look = appLook(id, custom);
  return (
    <li className={`rail-item${active ? ' on' : ''}`} style={{ '--c': look.color }}>
      <button className="rail-link" onClick={(e) => (e.shiftKey && canSplit ? onBeside(id) : onOpen(id))}
        aria-current={active ? 'page' : undefined}
        title={collapsed ? `${look.name}${n ? ` (${ALT} ${n})` : ''}` : n ? `${ALT} ${n}` : undefined}>
        <AppIcon id={id} custom={custom} size={28} lit={badge > 0} />
        <span className="rail-name">{look.name}</span>
        {loaded && !active && <i className="rail-live" aria-label="Open" />}
        {badge > 0 && <span className="rail-badge" aria-label={`${badge} waiting`}>{badge > 99 ? '99+' : badge}</span>}
      </button>
      {canSplit && !collapsed && (
        <button className="rail-beside" onClick={() => onBeside(id)} aria-label={`Open ${look.name} beside`} title="Open beside (Shift-click)">
          <SquareSplitHorizontal weight="bold" aria-hidden="true" />
        </button>
      )}
    </li>
  );
}

/** The sidebar. `view` and `side` are the apps on screen; `loaded` are kept running. */
export function Rail({ layout, badges, view, side, loaded, collapsed, now, user, inTab, onCollapse, onHome, onOpen, onBeside, onSearch, onSettings, onAccount, onShortcuts }) {
  const { pinned, groups, numbered } = railOrder(layout);
  const custom = layout.custom;
  const splitFrom = view && paneable(view, inTab);
  const item = (id) => (
    <RailItem key={id} id={id} custom={custom} badge={badges[id]} active={view === id || side === id}
      loaded={loaded.includes(id)} n={numbered.indexOf(id) + 1 || null} collapsed={collapsed}
      canSplit={!!splitFrom && id !== view && paneable(id, inTab)} onOpen={onOpen} onBeside={onBeside} />
  );
  const time = now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return (
    <nav className={`rail${collapsed ? ' slim' : ''}`} aria-label="Apps">
      <div className="rail-top">
        <button className={`rail-home${!view ? ' on' : ''}`} onClick={onHome} aria-current={!view ? 'page' : undefined} title={`Home (Esc)`}>
          <span className="rail-mark"><House weight="fill" aria-hidden="true" /></span>
          <span className="rail-word">Hive</span>
          <span className="rail-time">{time}</span>
        </button>
        <button className="rail-search" onClick={onSearch} title={`Search (${MOD} K)`}>
          <MagnifyingGlass weight="bold" aria-hidden="true" />
          <span className="rail-name">Search</span>
          <kbd>{MOD} K</kbd>
        </button>
      </div>
      <div className="rail-scroll">
        {pinned.length > 0 && <ul className="rail-list" aria-label="Pinned">{pinned.map(item)}</ul>}
        {groups.map((g) => (
          <section key={g.name} className="rail-group">
            <h3 className="rail-head">{g.name}</h3>
            <ul className="rail-list" aria-label={g.name}>{g.apps.map(item)}</ul>
          </section>
        ))}
      </div>
      <div className="rail-foot">
        <button className="rail-tool" onClick={onAccount} title={user?.name || user?.email || 'Sign in'}>
          <UserCircle weight="bold" aria-hidden="true" /><span className="rail-name">{user ? (user.name || user.email || 'Account') : 'Sign in'}</span>
        </button>
        <button className="rail-tool" onClick={onSettings} title="Settings"><GearSix weight="bold" aria-hidden="true" /><span className="rail-name">Settings</span></button>
        <span className="rail-tools">
          <button className="rail-tool icon-only" onClick={onShortcuts} aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)"><Keyboard weight="bold" aria-hidden="true" /></button>
          <button className="rail-tool icon-only" onClick={onCollapse} aria-label={collapsed ? 'Show app names' : 'Hide app names'} title={`${collapsed ? 'Expand' : 'Collapse'} sidebar ([)`}><SidebarSimple weight="bold" aria-hidden="true" /></button>
        </span>
      </div>
    </nav>
  );
}

/** "Open beside": the apps that can share the screen with the one open now. */
export function BesidePicker({ current, custom, inTab, onPick, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    const out = (e) => { if (!ref.current?.contains(e.target)) onClose(); };
    const esc = (e) => { if (e.key === 'Escape') { e.preventDefault(); onClose(); } };
    document.addEventListener('pointerdown', out, true);
    window.addEventListener('keydown', esc, true);
    ref.current?.querySelector('button')?.focus();
    return () => { document.removeEventListener('pointerdown', out, true); window.removeEventListener('keydown', esc, true); };
  }, [onClose]);
  const ids = Object.keys(CATALOG).filter((id) => id !== current && paneable(id, inTab));
  return (
    <div className="beside-pick" ref={ref} role="menu" aria-label="Open beside">
      <p>Open beside {appLook(current, custom).name}</p>
      <div className="beside-grid">
        {ids.map((id) => (
          <button key={id} role="menuitem" onClick={() => onPick(id)}>
            <AppIcon id={id} custom={custom} size={24} /><span>{appLook(id, custom).name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** The divider between two panes: drag it, or use the arrow keys on it. */
export function SplitDivider({ split, setSplit, onDragging, onSwap }) {
  const start = (e) => {
    e.preventDefault();
    const area = e.currentTarget.parentElement.getBoundingClientRect();
    onDragging(true);
    const move = (ev) => setSplit(Math.min(0.75, Math.max(0.25, (ev.clientX - area.left) / area.width)));
    const up = () => { onDragging(false); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const key = (e) => {
    if (e.key === 'ArrowLeft') setSplit(Math.max(0.25, split - 0.05));
    else if (e.key === 'ArrowRight') setSplit(Math.min(0.75, split + 0.05));
    else return;
    e.preventDefault();
  };
  return (
    <div className="split-divider" role="separator" aria-orientation="vertical" aria-label="Resize the two apps" tabIndex={0}
      aria-valuenow={Math.round(split * 100)} aria-valuemin={25} aria-valuemax={75}
      onPointerDown={start} onKeyDown={key} onDoubleClick={() => setSplit(0.5)}>
      <button className="split-swap" onPointerDown={(e) => e.stopPropagation()} onClick={onSwap} aria-label="Swap sides" title="Swap sides">
        <ArrowsLeftRight weight="bold" aria-hidden="true" />
      </button>
    </div>
  );
}

const SHORTCUTS = [
  [`${MOD} K`, 'Search apps, tasks, trips, meals and chores'],
  [`${ALT} 1 – 9`, 'Open the app with that number in the sidebar'],
  ['Esc', 'Back to the home screen'],
  ['\\', 'Open beside, or close the second app'],
  ['[', 'Collapse or expand the sidebar'],
  ['Shift-click', 'Open an app from the sidebar beside the one you’re in'],
  ['?', 'Show these shortcuts'],
];

export function ShortcutsSheet({ onClose }) {
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', esc, true);
    return () => window.removeEventListener('keydown', esc, true);
  }, [onClose]);
  return (
    <div className="hive-layer scrim" onClick={onClose}>
      <div className="sheet-panel keys-panel" role="dialog" aria-modal="true" aria-labelledby="keys-title" onClick={(e) => e.stopPropagation()}>
        <div className="keys-head">
          <h2 id="keys-title">Keyboard shortcuts</h2>
          <button className="frame-btn" onClick={onClose} aria-label="Close"><X weight="bold" aria-hidden="true" /></button>
        </div>
        <dl className="keys">
          {SHORTCUTS.map(([k, what]) => (<div key={k}><dt><kbd>{k}</kbd></dt><dd>{what}</dd></div>))}
        </dl>
        <p className="keys-note">While you’re typing in an app, the keys go to that app. Click the sidebar first.</p>
      </div>
    </div>
  );
}
