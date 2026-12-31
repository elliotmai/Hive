import { useRef, useState } from 'react';
import { CaretLeft, ListBullets, PaperPlaneRight, Sparkle, SquaresFour } from '@phosphor-icons/react';
import { CATALOG } from '@/config/catalog';
import { ASK_EVENT } from './state';
import { AskPanel } from './AskPanel';
import { placeOf } from './places';
import { askConfig, askFor, canAsk } from './askApi';
import '@/styles/shell.css';

/**
 * The redesign's shared frame for every Hive app (docs/redesign-shell.md):
 *
 *   ┌ Hive ‹  ·  Title  ·  [actions] [List] ┐   top bar: Hive always top left
 *   │                                       │
 *   │   children: the app's object (dial,   │   the body scrolls; it is padded
 *   │   deck, pinboard…) or its list        │   so nothing hides under the bar
 *   │                                       │
 *   └ ( Ask about … ............ ) ( + )    ┘   Ask bar and one main action
 *
 * The app's color comes from the catalog (`app` id) as --app-base on the root; shell.css lights it as --app, so
 * every part of the shell and the app inside can use var(--app).
 */
export function AppShell({ app, title, onHome, actions, list, ask, fab, tone = 'paper', className = '', children }) {
  const color = CATALOG[app]?.color || 'var(--ink)';
  const name = title ?? CATALOG[app]?.name ?? '';
  const askOn = ask !== false;
  return (
    <div className={`hs ${tone === 'ink' ? 'hs-ink' : ''} ${askOn || fab ? 'hs-has-dock' : ''} ${className}`} style={{ '--app-base': color, '--place': placeOf(app) }} data-shell-app={app}>
      <header className="hs-bar">
        <HiveButton onClick={onHome} />
        <h1 className="hs-title">{name}</h1>
        <div className="hs-actions">
          {actions}
          {list && <ListSwitch on={list.on} onChange={list.set} objectLabel={list.objectLabel} />}
        </div>
      </header>
      <main className="hs-body">{children}</main>
      {(askOn || fab) && (
        <div className="hs-dock">
          {askOn ? <AskBar app={app} {...(ask || {})} /> : <span className="hs-dock-gap" />}
          {fab && (
            <button type="button" className="hs-fab" onClick={fab.onClick} aria-label={fab.label} title={fab.label} disabled={fab.disabled}>
              <fab.icon size={26} weight="bold" aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** "‹ Hive": always the top-left corner, always goes home (or closes this side of a split). */
export function HiveButton({ onClick }) {
  return (
    <button type="button" className="hs-hive" onClick={onClick} aria-label="Back to Hive">
      <CaretLeft size={16} weight="bold" aria-hidden="true" />Hive
    </button>
  );
}

/** A round 44px icon button for the top bar's right side. */
export function ShellButton({ icon: Icon, label, onClick, pressed, disabled, why }) {
  return (
    <button type="button" className="hs-ib" onClick={onClick} aria-label={label} title={disabled && why ? why : label}
      aria-pressed={pressed === undefined ? undefined : !!pressed} disabled={disabled}>
      <Icon size={20} weight={pressed ? 'fill' : 'bold'} aria-hidden="true" />
    </button>
  );
}

/** The "list is one tap away" switch: the app's object, or a plain list of the same things. */
export function ListSwitch({ on, onChange, objectLabel = 'Picture' }) {
  return (
    <button type="button" className="hs-switch" onClick={() => onChange(!on)} aria-pressed={!!on}
      aria-label={on ? `Show the ${objectLabel.toLowerCase()}` : 'Show as a list'}>
      {on ? <SquaresFour size={18} weight="bold" aria-hidden="true" /> : <ListBullets size={18} weight="bold" aria-hidden="true" />}
      <span>{on ? objectLabel : 'List'}</span>
    </button>
  );
}

/**
 * The Ask bar: one field at the bottom of every app. `onAsk(text)` handles it;
 * without one, the question goes to Hive (ASK_EVENT). `placeholder` names what
 * this app can be asked about.
 *
 * `assist`: this app can be asked (shell/askApi.js lists them). The text opens
 * the Ask Hive panel. With `onAsk` too, `onAsk(text)` goes first (the app's
 * instant add) and only a `false` answer opens the panel.
 */
export function AskBar({ app, placeholder, onAsk, busy, assist, onChanged }) {
  const [text, setText] = useState('');
  const [panel, setPanel] = useState(null); // { text } while the Ask Hive panel is open
  const input = useRef(null);
  const send = async (e) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || busy) return;
    const open = assist && canAsk(app);
    if (onAsk) {
      const out = await onAsk(t);
      if (!(open && out === false)) { setText(''); input.current?.blur(); return; }
    } else if (!open) window.dispatchEvent(new CustomEvent(ASK_EVENT, { detail: { app, text: t } }));
    if (open) setPanel({ text: t });
    setText('');
    input.current?.blur();
  };
  return (
    <>
      <form className="hs-ask" onSubmit={send} role="search">
        <Sparkle size={20} weight="fill" className="hs-ask-mark" aria-hidden="true" />
        <label className="hs-sr" htmlFor={`hs-ask-${app}`}>{placeholder || 'Ask Hive'}</label>
        <input id={`hs-ask-${app}`} ref={input} value={text} onChange={(e) => setText(e.target.value)}
          placeholder={placeholder || 'Ask Hive anything'} enterKeyHint="send" autoComplete="off" />
        {text.trim() && (
          <button type="submit" className="hs-ask-go" aria-label="Send" disabled={busy}>
            <PaperPlaneRight size={18} weight="fill" aria-hidden="true" />
          </button>
        )}
      </form>
      {panel && <AskPanel {...askConfig(app)} {...askFor(app)} initialText={panel.text} onChanged={onChanged} onClose={() => setPanel(null)} />}
    </>
  );
}
