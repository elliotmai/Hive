import { returnQuery } from './frameReturn';
import { isStuck } from './stuckFrame';
import { useEffect, useRef, useState } from 'react';
import { ArrowClockwise, ArrowDown, ArrowSquareOut, ArrowUp, CaretLeft, Minus, SquareSplitHorizontal, X } from '@phosphor-icons/react';
import { AUDIENCE, CATALOG, appIds, appLook, appUrl } from '@/config/catalog';
import { AppIcon } from './Home';
import { AppPages } from './AppPages';
import { forgetFrame, markFrameReady } from './frameReady';
import { locate, placedApps, placedWidgets, setStack, unstack } from './layout';
import { Widget, WIDGETS, widgetIds } from './widgets';
import { UI } from './glyphs';

/** Close on Escape and put focus inside, like any dialog. */
function useDialog(onClose) {
  const ref = useRef(null);
  const close = useRef(onClose);
  close.current = onClose; // callers pass a new function each render: focus must not jump back each time
  useEffect(() => {
    const prev = document.activeElement;
    const first = ref.current?.querySelector('button, input, a');
    // In a folder, the first app of the page it opens at, or focus would turn it back to page one.
    (first?.closest('.app-pages') ? ref.current.querySelector('[data-now] button') : first)?.focus();
    const esc = (e) => { if (e.key === 'Escape') close.current(); };
    window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('keydown', esc); prev?.focus?.(); };
  }, []);
  return ref;
}

export function FolderView({ folder, origin, still, start, custom, badges = {}, editing, spare = [], onOpen, onRename, onTakeOut, onAddApp, onDelete, onClose }) {
  const ref = useDialog(onClose);
  const [name, setName] = useState(folder.name);
  const [adding, setAdding] = useState(false);
  // Bloom out of the folder's icon: start at its spot and size, then grow.
  const from = origin ? { '--fx': `${origin.left + origin.width / 2 - window.innerWidth / 2}px`, '--fy': `${origin.top + origin.height / 2 - window.innerHeight / 2}px` } : {};
  return (
    <div className={`scrim hive-layer folder-scrim${still ? ' still' : ''}`} onClick={onClose}>
      <div className="folder-open" style={from} role="dialog" aria-modal="true" aria-label={`${folder.name} folder`} ref={ref} onClick={(e) => e.stopPropagation()}>
        {editing
          ? <input className="folder-name" value={name} aria-label="Folder name" onChange={(e) => setName(e.target.value)} onBlur={() => onRename(name)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
          : <h2 className="folder-title">{folder.name}</h2>}
        <AppPages apps={folder.apps} grid="folder-grid" start={start} badges={badges} label={folder.name} arrows
          cell={(id) => (
            <div className="tile" key={id}>
              <button className="tile-btn" onClick={(e) => !editing && onOpen(id, e.currentTarget.querySelector('.icon'))}>
                <AppIcon id={id} custom={custom} badge={badges[id]} /><span className="tile-name">{appLook(id, custom).name}</span>
              </button>
              {editing && (
                <button className="badge-out" aria-label={`Move ${appLook(id, custom).name} out of the folder`} onClick={() => onTakeOut(id)}>
                  <ArrowUp weight="bold" aria-hidden="true" />
                </button>
              )}
            </div>
          )} />
        {editing && (
          <>
            <p className="sheet-note">Tap the arrow to move an app back to the home screen.</p>
            {adding && (
              <div className="add-list folder-add" role="group" aria-label="Add an app to this folder">
                {spare.length ? spare.map((id) => (
                  <button key={id} className="add-row" onClick={() => onAddApp(id)}>
                    <AppIcon id={id} custom={custom} size={40} /><span><b>{appLook(id, custom).name}</b></span><span className="add-plus" aria-hidden="true">+</span>
                  </button>
                )) : <p className="sheet-note">No other apps are on your home screen.</p>}
              </div>
            )}
            <div className="folder-actions">
              <button className="pill" onClick={() => setAdding((a) => !a)}>{adding ? 'Done adding' : 'Add apps'}</button>
              <button className="pill danger" onClick={onDelete}>Delete folder</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** New folder: name it and tick two or more apps from the home screen. */
export function NewFolderSheet({ layout, custom = {}, onCreate, onClose }) {
  const ref = useDialog(onClose);
  const [name, setName] = useState('');
  const [chosen, setChosen] = useState([]);
  const apps = appIds.filter((id) => locate(layout, id)?.item.k === 'app');
  const toggle = (id) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  return (
    <div className="scrim hive-layer" onClick={onClose}>
      <div className="sheet-panel" role="dialog" aria-modal="true" aria-label="New folder" ref={ref} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><h2>New folder</h2><button className="pill" onClick={onClose}>Cancel</button></div>
        <input className="folder-name" value={name} placeholder="Folder name" aria-label="Folder name" onChange={(e) => setName(e.target.value)} />
        <p className="sheet-note">Pick two or more apps.</p>
        <div className="add-list">
          {apps.map((id) => (
            <label key={id} className="add-row">
              <AppIcon id={id} custom={custom} size={40} />
              <span><b>{appLook(id, custom).name}</b></span>
              <input type="checkbox" className="switch-input" checked={chosen.includes(id)} onChange={() => toggle(id)} />
            </label>
          ))}
        </div>
        <div className="pick-foot">
          <button className="pill strong" disabled={chosen.length < 2} onClick={() => onCreate(chosen, name)}>
            {chosen.length < 2 ? 'Pick two or more' : `Make folder of ${chosen.length}`}
          </button>
        </div>
      </div>
    </div>
  );
}

const SIZE_NAMES = [['s', 'Small'], ['m', 'Medium'], ['l', 'Large']];
const DEFAULT_SIZE = { today: 'm' };

/** One widget in the picker: a live preview at the size you choose, and Add. */
function WidgetPick({ w, data, now, custom, onAdd }) {
  const [size, setSize] = useState(DEFAULT_SIZE[w] || 's');
  const def = WIDGETS[w];
  return (
    <div className="pick">
      <div className={`pick-preview size-${size}`} aria-hidden="true" inert="">
        <Widget w={w} size={size} data={data} now={now} color={appLook(def.app, custom).color} onOpen={() => {}} still />
      </div>
      <div className="pick-foot">
        <span><b>{def.label}</b><small>From {CATALOG[def.app].name}</small></span>
        <div className="seg seg-mini" role="radiogroup" aria-label={`${def.label} size`}>
          {SIZE_NAMES.map(([s, name]) => (
            <button key={s} role="radio" aria-checked={size === s} onClick={() => setSize(s)}>{name}</button>
          ))}
        </div>
        <button className="pill strong" onClick={() => onAdd(w, size)}>Add widget</button>
      </div>
    </div>
  );
}

/**
 * Add to the home screen: a widget gallery with live previews (pick a size,
 * see it with today's data), then every app not on the home screen yet.
 */
/** Where a widget is now, for pickers: on its own, in a stack, or not on the home screen. */
function whereIs(layout, w) {
  const s = layout.grid.find((i) => i.k === 'stack' && i.widgets.includes(w));
  if (s) return 'In a stack now: it moves';
  return placedWidgets(layout).has(w) ? 'On your home screen: it moves' : null;
}

/** Add a stack: tick the widgets that go in it (top first, in the order you tick), pick a size. */
function StackPick({ layout, onAddStack }) {
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState([]);
  const [size, setSize] = useState('s');
  const toggle = (w) => setChosen((c) => (c.includes(w) ? c.filter((x) => x !== w) : [...c, w]));
  if (!open) {
    return (
      <button className="add-row add-stack" onClick={() => setOpen(true)}>
        <span className="add-stack-icon" aria-hidden="true">{UI.grid()}</span>
        <span><b>Add a stack</b><small>Several widgets in one spot. Swipe through them, or let it turn to what matters now.</small></span>
        <span className="add-plus" aria-hidden="true">+</span>
      </button>
    );
  }
  return (
    <div className="stack-pick">
      <h3 className="sheet-sub">New stack: pick two or more widgets</h3>
      <div className="add-list" role="group" aria-label="Widgets in the new stack">
        {widgetIds.map((w) => {
          const n = chosen.indexOf(w);
          const note = whereIs(layout, w);
          return (
            <label key={w} className="add-row">
              <AppIcon id={WIDGETS[w].app} size={40} />
              <span><b>{WIDGETS[w].label}</b><small>{n >= 0 ? (n === 0 ? 'On top' : `${n + 1}${['st', 'nd', 'rd'][n] || 'th'} in the stack`) : note || `From ${CATALOG[WIDGETS[w].app].name}`}</small></span>
              <input type="checkbox" className="switch-input" checked={n >= 0} onChange={() => toggle(w)} />
            </label>
          );
        })}
      </div>
      <div className="pick-foot">
        <div className="seg seg-mini" role="radiogroup" aria-label="Stack size">
          {SIZE_NAMES.map(([s, name]) => (
            <button key={s} role="radio" aria-checked={size === s} onClick={() => setSize(s)}>{name}</button>
          ))}
        </div>
        <button className="pill" onClick={() => { setOpen(false); setChosen([]); }}>Cancel</button>
        <button className="pill strong" disabled={chosen.length < 2} onClick={() => { onAddStack(chosen, size); setOpen(false); setChosen([]); }}>
          {chosen.length < 2 ? 'Pick two or more' : `Add stack of ${chosen.length}`}
        </button>
      </div>
    </div>
  );
}

/** "Stack with…": pick a widget to stack on this widget or stack. */
export function StackWithSheet({ targetKey, layout, onPick, onClose }) {
  const ref = useDialog(onClose);
  const target = locate(layout, targetKey)?.item;
  if (!target) return null;
  const inIt = target.k === 'stack' ? target.widgets : [target.w];
  const name = target.k === 'stack' ? 'this stack' : WIDGETS[target.w].label;
  return (
    <div className="scrim hive-layer" onClick={onClose}>
      <div className="sheet-panel" role="dialog" aria-modal="true" aria-label={`Stack with ${name}`} ref={ref} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><h2>Stack with {name}</h2><button className="pill" onClick={onClose}>Cancel</button></div>
        <p className="sheet-note">Pick a widget to put on top. They share one spot; swipe to turn between them.</p>
        <div className="add-list">
          {widgetIds.filter((w) => !inIt.includes(w)).map((w) => (
            <button key={w} className="add-row" onClick={() => onPick(w)}>
              <AppIcon id={WIDGETS[w].app} size={40} />
              <span><b>{WIDGETS[w].label}</b><small>{whereIs(layout, w) || `From ${CATALOG[WIDGETS[w].app].name}`}</small></span>
              <span className="add-plus" aria-hidden="true">+</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function AddSheet({ layout, apps: all, data, now, custom = {}, onAddApp, onAddWidget, onAddStack, onClose }) {
  const ref = useDialog(onClose);
  const onHome = placedApps(layout);
  const widgetsOn = placedWidgets(layout);
  const apps = all.filter((id) => !onHome.has(id));
  const widgets = widgetIds.filter((w) => !widgetsOn.has(w));
  return (
    <div className="scrim hive-layer" onClick={onClose}>
      <div className="sheet-panel sheet-wide" role="dialog" aria-modal="true" aria-label="Add to the home screen" ref={ref} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><h2>Add to home screen</h2><button className="pill" onClick={onClose}>Close</button></div>
        <h3 className="sheet-sub">Stacks</h3>
        <div className="add-list"><StackPick layout={layout} onAddStack={onAddStack} /></div>
        <h3 className="sheet-sub">Widgets</h3>
        {widgets.length ? (
          <div className="picks">
            {widgets.map((w) => <WidgetPick key={w} w={w} data={data} now={now} custom={custom} onAdd={onAddWidget} />)}
          </div>
        ) : <p className="sheet-note">Every widget is on your home screen. To make room, add a stack above, or choose Stack with… on a widget.</p>}
        <h3 className="sheet-sub">Apps</h3>
        {apps.length ? (
          <div className="add-list">
            {apps.map((id) => (
              <button key={id} className="add-row" onClick={() => onAddApp(id)}>
                <AppIcon id={id} size={40} />
                <span><b>{CATALOG[id].name}</b><small>{CATALOG[id].blurb}</small></span>
                <span className="chip">{AUDIENCE[CATALOG[id].audience]}</span>
                <span className="add-plus" aria-hidden="true">+</span>
              </button>
            ))}
          </div>
        ) : <p className="sheet-note">Every app is on your home screen. Remove one with the minus badge to see it here.</p>}
      </div>
    </div>
  );
}

/** A stack's widgets: their order, take one out, add one, and whether it turns by itself. */
export function StackSheet({ stack, layout, setLayout, onClose }) {
  const ref = useDialog(onClose);
  const free = widgetIds.filter((w) => !placedWidgets(layout).has(w));
  const order = (from, to) => {
    const ws = [...stack.widgets];
    const [w] = ws.splice(from, 1);
    ws.splice(to, 0, w);
    setLayout((l) => setStack(l, stack.key, { widgets: ws }));
  };
  return (
    <div className="scrim hive-layer" onClick={onClose}>
      <div className="sheet-panel" role="dialog" aria-modal="true" aria-label="Edit stack" ref={ref} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><h2>Edit stack</h2><button className="pill" onClick={onClose}>Done</button></div>
        <label className="set-row">
          <span><b>Turn by itself</b><small>Shows what matters now: chores in the morning, dinner from mid-afternoon, an event about to start. Turning it by hand holds for half an hour.</small></span>
          <input type="checkbox" className="switch-input" checked={stack.rotate} onChange={(e) => setLayout((l) => setStack(l, stack.key, { rotate: e.target.checked }))} />
        </label>
        <h3 className="sheet-sub">In this stack, top first</h3>
        <div className="add-list">
          {stack.widgets.map((w, i) => (
            <div key={w} className="add-row">
              <AppIcon id={WIDGETS[w].app} size={40} />
              <span><b>{WIDGETS[w].label}</b><small>From {CATALOG[WIDGETS[w].app].name}</small></span>
              <span className="row-tools">
                <button className="tool" disabled={i === 0} onClick={() => order(i, i - 1)} aria-label={`Move ${WIDGETS[w].label} up`}>
                  <ArrowUp weight="bold" aria-hidden="true" />
                </button>
                <button className="tool" disabled={i === stack.widgets.length - 1} onClick={() => order(i, i + 1)} aria-label={`Move ${WIDGETS[w].label} down`}>
                  <ArrowDown weight="bold" aria-hidden="true" />
                </button>
                <button className="tool" onClick={() => { setLayout((l) => unstack(l, stack.key, w)); if (stack.widgets.length <= 2) onClose(); }} aria-label={`Take ${WIDGETS[w].label} out of the stack`}>
                  <Minus weight="bold" aria-hidden="true" />
                </button>
              </span>
            </div>
          ))}
        </div>
        {free.length > 0 && (
          <>
            <h3 className="sheet-sub">Add to this stack</h3>
            <div className="add-list">
              {free.map((w) => (
                <button key={w} className="add-row" onClick={() => setLayout((l) => setStack(l, stack.key, { add: w }))}>
                  <AppIcon id={WIDGETS[w].app} size={40} />
                  <span><b>{WIDGETS[w].label}</b><small>From {CATALOG[WIDGETS[w].app].name}</small></span>
                  <span className="add-plus" aria-hidden="true">+</span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** What an app made in Live Canvas may do in its frame: everything it needs, but never move Hive itself to another page. */
const MADE_MAY = 'allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads';

/**
 * A non-native app, full screen inside Hive. The top bar has Home, Reload and
 * Open in its own tab. (No swipe-up home bar at the bottom: it fought the
 * device's own home gesture.)
 */
export function AppFrame({ id, visible, onHome, path, desk, pane, custom, onPath, onBeside, onClosePane, picker, ownBar, reload = 0 }) {
  const a = CATALOG[id];
  const [nonce, setNonce] = useState(0);
  const [back] = useState(() => returnQuery(id)); // the first load only: what Google handed back for this app
  const src = `${appUrl(id, path?.path)}${back}`;
  // Has the app spoken to Hive since this load began? (It asks for the sign-in the moment it starts.)
  const frameRef = useRef(null);
  const [heard, setHeard] = useState(false);
  const [openedAt, setOpenedAt] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { setHeard(false); setOpenedAt(Date.now()); }, [id, nonce, reload, path?.n]);
  useEffect(() => {
    if (!a.session) return undefined;
    const on = (e) => { if (e.source && e.source === frameRef.current?.contentWindow) setHeard(true); };
    window.addEventListener('message', on);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => { window.removeEventListener('message', on); clearInterval(tick); };
  }, [a.session]);
  const stuck = isStuck({ talks: Boolean(a.session && a.url), visible, heard, openedAt, now });
  // A fresh load (reload, or a shortcut to another page) isn't ready until it loads; an app not online yet is ready at once.
  useEffect(() => { if (a.url) forgetFrame(id); else markFrameReady(id); }, [id, nonce, reload, path?.n, a.url]);
  // On a laptop the sidebar is the way home, so the bar holds the app's own
  // pages instead (its shortcuts, opened right here) and "Open beside".
  const jumps = desk ? (a.shortcuts || []).filter((s) => s.path.startsWith('/')) : [];
  return (
    // Parked, not removed, when not showing: kept laid out and loaded (hidden
    // with visibility), so opening it again is instant and costs no layout.
    <div className={`frame-view ${visible ? '' : 'parked'}${pane ? ` pane-${pane}` : ''}${ownBar ? ' owned' : ''}`} data-app-view={id} aria-hidden={visible ? undefined : 'true'} inert={visible ? undefined : ''}>
      {/* An app with its own Hive button (public/hive-chrome.js) is the only header: Hive's bar steps aside. */}
      {ownBar && picker && <div className="frame-pickhost">{picker}</div>}
      <div className="frame-bar" style={{ '--c': a.color }} hidden={ownBar}>
        {desk ? (
          <span className="frame-who"><AppIcon id={id} custom={custom} size={26} /><b>{appLook(id, custom).name}</b></span>
        ) : (
          <button className="frame-home" onClick={onHome} aria-label="Back to the Hive home screen">
            <CaretLeft weight="bold" aria-hidden="true" />Home
          </button>
        )}
        {!desk && <b className="frame-title">{a.name}</b>}
        {desk && (
          <span className="frame-jumps">
            {jumps.map((j) => <button key={j.path} className="frame-jump" onClick={() => onPath?.(j.path)}>{j.label}</button>)}
          </span>
        )}
        {a.url && (
          <span className="frame-actions">
            {desk && onBeside && (
              <button className="frame-btn" aria-label={`Open another app beside ${a.name}`} title={"Open beside (\\)"} aria-haspopup="menu" onClick={onBeside}>
                <SquareSplitHorizontal weight="bold" aria-hidden="true" />
              </button>
            )}
            <button className="frame-btn" aria-label={`Reload ${a.name}`} title="Reload" onClick={() => setNonce((n) => n + 1)}>
              <ArrowClockwise weight="bold" aria-hidden="true" />
            </button>
            <a className="frame-btn" href={src} target="_blank" rel="noopener noreferrer" aria-label={`Open ${a.name} in its own tab`} title="Open in its own tab">
              <ArrowSquareOut weight="bold" aria-hidden="true" />
            </a>
            {desk && onClosePane && (
              <button className="frame-btn" aria-label={`Close ${a.name} on this side`} title={"Close this side (\\)"} onClick={onClosePane}>
                <X weight="bold" aria-hidden="true" />
              </button>
            )}
          </span>
        )}
        {!ownBar && picker}
      </div>
      {a.url ? (
        <>
        <iframe sandbox={a.made ? MADE_MAY : undefined} ref={frameRef} key={`${nonce + reload}:${path?.n || 0}`} className="frame" src={src} title={a.name} data-app={id}
          onLoad={() => markFrameReady(id)}
          allow="geolocation; camera; microphone; clipboard-read; clipboard-write; fullscreen; web-share" />
        {stuck && (
          <div className="frame-stuck" role="status">
            <b>{a.name} isn’t loading.</b>
            <span>A security check or a slow connection can hold it up.</span>
            <button type="button" onClick={() => setNonce((n) => n + 1)}>Try again</button>
            <a href={src} target="_blank" rel="noopener noreferrer">Open in its own tab</a>
          </div>
        )}
        </>
      ) : (
        <div className="frame-missing">
          <AppIcon id={id} size={72} />
          <h2>{a.name} isn&apos;t online yet</h2>
          <p>It will open right here once it&apos;s online.</p>
        </div>
      )}
    </div>
  );
}
