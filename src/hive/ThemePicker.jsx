import { Check } from '@phosphor-icons/react';
import { CATEGORIES, THEMES, themeFor } from './themes';

/** The original's own colors, for its picture here (tokens.css). */
const BASE = {
  light: { '--bg': '#e8ece6', '--surface': '#fafbf8', '--ink': '#1c2420', '--line': '#c9d0c6' },
  dark: { '--bg': '#121513', '--surface': '#1d221e', '--ink': '#e7ebe6', '--line': '#323a34' },
};
const DOTS = ['#2f7a4a', '#9c3a5c', '#1f7fa6', '#c2553a'];

/** A tiny home screen in a theme's own colors, type and corners. */
function Preview({ id, dark }) {
  const t = THEMES[id];
  const v = { ...(t.dark === null || !t.dark ? BASE[t.dark === null && dark ? 'dark' : 'light'] : BASE.dark), ...themeFor(id, dark).vars };
  if (t.world) {
    return <span className="tp-pic" style={{ background: `center / cover url(${t.thumb}) #0f1f2b` }}><span className="tp-lamps">{[0, 1, 2, 3].map((i) => <i key={i} className={i === 1 ? 'lit' : ''} style={{ '--lamp': v['--lantern'] || '#ff9458' }} />)}</span></span>;
  }
  return (
    <span className="tp-pic" style={{ ...v, background: v['--theme-wall'] || v['--bg'], color: v['--ink'] }}>
      <b style={{ fontFamily: v['--font-clock'] || '"Barlow Semi Condensed", var(--font)' }}>9:41</b>
      <span className="tp-card" style={{ background: v['--surface'], border: v['--edge'] || `1px solid ${v['--line']}`, borderRadius: v['--r-md'] || 8, boxShadow: v['--lift'] ? `2px 2px 0 ${v['--ink']}` : 'none' }}><i /><i /></span>
      <span className="tp-icons">{DOTS.map((c) => <i key={c} style={{ background: c, borderRadius: v['--r-icon'] || '26%', filter: v['--icon-tone'] || 'none' }} />)}</span>
    </span>
  );
}

/** Every theme, by category. `only` keeps some (the TV's); each is a button that puts it on at once. */
export function ThemePicker({ value, onPick, dark = false, only = null, busy = false }) {
  return CATEGORIES.map(([cat, name]) => {
    const list = Object.entries(THEMES).filter(([id, t]) => t.category === cat && (!only || only.includes(id)));
    if (!list.length) return null;
    return (
      <div key={cat} role="group" aria-label={name}>
        <p className="walls-group">{name}</p>
        <div className="themes">
          {list.map(([id, t]) => (
            <button key={id} type="button" className={`theme-card ${value === id ? 'on' : ''}`} aria-pressed={value === id} disabled={busy} onClick={() => onPick(id)}>
              <Preview id={id} dark={dark} />
              <span className="theme-name">{t.name}{value === id && <Check size={18} weight="bold" aria-hidden="true" />}</span>
            </button>
          ))}
        </div>
      </div>
    );
  });
}
