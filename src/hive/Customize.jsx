import { useEffect, useRef, useState } from 'react';
import { CATALOG, appLook } from '@/config/catalog';
import { useTheme } from '@/context/ThemeContext';
import { AppIcon } from './Home';
import { GLYPHS } from './glyphs';
import { setCustom } from './layout';
import { DEFAULT_REST } from './ClockScreen';
import { homeStyle, photoToWallpaper, wallOf, wallsFor } from './look';
import { ThemePicker } from './ThemePicker';
import { THEMES } from './themes';
import { WIDGETS, widgetIds } from './widgets';

/** Escape closes, focus goes inside, and back where it was after. */
function useSheet(onClose) {
  const ref = useRef(null);
  useEffect(() => {
    const prev = document.activeElement;
    ref.current?.querySelector('button, input')?.focus({ preventScroll: true });
    const esc = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('keydown', esc); prev?.focus?.({ preventScroll: true }); };
  }, [onClose]);
  return ref;
}

function Seg({ value, options, onChange, label }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={String(v)} role="radio" aria-checked={value === v} aria-selected={value === v} onClick={() => onChange(v)}>{text}</button>
      ))}
    </div>
  );
}

function Toggle({ label, hint, checked, onChange }) {
  return (
    <label className="set-row">
      <span><b>{label}</b>{hint && <small>{hint}</small>}</span>
      <input type="checkbox" className="switch-input" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

function Wall({ name, css, on = false, onPick }) {
  return (
    <button className={`wall ${on ? 'on' : ''}`} onClick={onPick} aria-pressed={on}>
      <span className="wall-swatch" style={{ background: css }} /><small>{name}</small>
    </button>
  );
}

/** Theme, wallpaper & home screen. Every change shows on the home screen behind the sheet as you make it. */
export function AppearanceSheet({ fridge, look, setLook, photo, setPhoto, onClose, onShowClock }) {
  const ref = useSheet(onClose);
  const { theme: mode, setTheme, dark } = useTheme();
  const theme = THEMES[look.theme] || THEMES.classic;
  const ownWall = wallOf({ ...look, wallpaper: 'own' }, null, dark);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (v) => setLook((l) => ({ ...l, [k]: v }));
  const rest = { ...DEFAULT_REST, ...look.rest };
  const setRest = (patch) => setLook((l) => ({ ...l, rest: { ...DEFAULT_REST, ...l.rest, ...patch } }));
  const toggleSlot = (n, w) => {
    const slots = rest.slots.map((s) => s.filter((x) => x !== w));
    if (!rest.slots[n].includes(w)) slots[n] = [...slots[n], w];
    setRest({ slots });
  };
  const badgeMode = !look.badges ? 'off' : look.badgeStyle || 'count';

  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true); setErr('');
    try {
      const p = await photoToWallpaper(file);
      setPhoto(p);
      setLook((l) => ({ ...l, wallpaper: 'photo' }));
    } catch {
      setErr('That photo couldn’t be used. Try a JPEG or PNG.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="scrim hive-layer see-through" onClick={onClose}>
      <div className="sheet-panel" role="dialog" aria-modal="true" aria-label="Theme and home screen" ref={ref} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><h2>Theme &amp; home screen</h2><button className="pill" onClick={onClose}>Done</button></div>

        <div className="set-row stack"><span><b>Home</b><small>Map: your apps as islands to tap or pinch into. Icons: pages of icons and widgets, which you can arrange.</small></span>
          <Seg label="Home" value={homeStyle(look, fridge)} onChange={set('home')} options={[['map', 'Map'], ['icons', 'Icons']]} /></div>

        <h3 className="sheet-sub">Theme</h3>
        <p className="sheet-note">Changes all of Hive on this device, and the Hive apps inside it.</p>
        <ThemePicker value={look.theme} dark={dark} onPick={(id) => setLook((l) => ({ ...l, theme: id, wallpaper: 'own' }))} />
        <div className="set-row stack"><span><b>Light or dark</b><small>{look.theme === 'classic' ? 'For Hive and the Fridge Board.' : 'For the Fridge Board. This theme has its own light.'}</small></span>
          <Seg label="Light or dark" value={mode} onChange={setTheme} options={[['light', 'Light'], ['dark', 'Dark']]} /></div>

        <h3 className="sheet-sub">Wallpaper</h3>
        <div className="walls">
          <Wall name="From the theme" on={look.wallpaper === 'own' || (look.wallpaper === 'photo' && !photo)} css={ownWall.thumb || ownWall.css} onPick={() => set('wallpaper')('own')} />
          <label className={`wall ${look.wallpaper === 'photo' ? 'on' : ''}`}>
            <span className="wall-swatch wall-photo" style={photo ? { backgroundImage: `url(${photo.dataUrl})` } : undefined}>{!photo && '+'}</span>
            <small>{busy ? 'Loading…' : photo ? 'Your photo' : 'Choose photo'}</small>
            <input type="file" accept="image/*" hidden onChange={pick} />
          </label>
          {photo && look.wallpaper !== 'photo' && <Wall name="Use your photo" css={`center / cover url(${photo.dataUrl})`} onPick={() => set('wallpaper')('photo')} />}
        </div>
        {photo && look.wallpaper === 'photo' && <button className="link-btn" onClick={() => { setPhoto(null); set('wallpaper')('own'); }}>Remove your photo</button>}
        {err && <p className="auth-msg bad" role="alert">{err}</p>}
        {wallsFor(look).map(([group, list]) => (
          <div key={group} role="group" aria-label={group}>
            <p className="walls-group">{group}</p>
            <div className="walls">{list.map(([k, w]) => <Wall key={k} name={w.name} css={w.thumb || w.css} on={look.wallpaper === k} onPick={() => set('wallpaper')(k)} />)}</div>
          </div>
        ))}
        <Toggle label="Dim wallpaper" hint="Darker behind the icons, easier on the eyes at night." checked={look.dim} onChange={set('dim')} />
        {theme.world && <Toggle label={theme.move} hint="Moving over the home screen. It stops if this device asks for less motion." checked={look.rain !== false} onChange={set('rain')} />}
        <Toggle label="Color from wallpaper" hint="The dock, folders and page dots take their color from the wallpaper or your photo." checked={look.wallColor !== false} onChange={set('wallColor')} />

        <h3 className="sheet-sub">Icons</h3>
        <div className="set-row stack"><span><b>Style</b><small>{theme.world ? 'A lamp lights when something is waiting in its app. Unlit keeps them all dark; Tinted takes the wallpaper’s color.' : 'Dark and tinted keep each symbol, so apps stay easy to find.'}</small></span>
          <Seg label="Icon style" value={look.iconStyle || 'color'} onChange={set('iconStyle')} options={theme.world ? [['color', 'Lamps'], ['dark', 'Unlit'], ['tinted', 'Tinted']] : [['color', 'Color'], ['dark', 'Dark'], ['tinted', 'Tinted']]} /></div>
        <div className="set-row stack"><span><b>Size</b></span><Seg label="Icon size" value={look.iconSize} onChange={set('iconSize')} options={[['s', 'Small'], ['m', 'Medium'], ['l', 'Large']]} /></div>
        <div className="set-row stack"><span><b>Columns</b><small>Auto fits the screen: 4 on a phone, more on a tablet.</small></span>
          <Seg label="Columns" value={look.cols} onChange={set('cols')} options={[['auto', 'Auto'], ['4', '4'], ['5', '5'], ['6', '6'], ['8', '8']]} /></div>
        <div className="set-row stack"><span><b>Rows</b><small>Compact fits another row on most screens.</small></span>
          <Seg label="Row spacing" value={look.density || 'roomy'} onChange={set('density')} options={[['roomy', 'Roomy'], ['compact', 'Compact']]} /></div>
        <Toggle label="Show names under icons" checked={look.labels} onChange={set('labels')} />
        <div className="set-row stack"><span><b>Badges</b><small>What&apos;s waiting in an app, like chores left or things to buy.</small></span>
          <Seg label="Badges" value={badgeMode} onChange={(v) => setLook((l) => ({ ...l, badges: v !== 'off', badgeStyle: v === 'off' ? l.badgeStyle : v }))}
            options={[['count', 'Numbers'], ['dot', 'Dot'], ['off', 'Off']]} /></div>

        <h3 className="sheet-sub">Apps</h3>
        <Toggle label="Open apps inside Hive" checked={look.inside !== false} onChange={set('inside')}
          hint="On: every app opens inside Hive. Off: every app opens in its own tab. To choose for one app, press and hold its icon." />

        <h3 className="sheet-sub">Home screen</h3>
        <Toggle label="Line under the clock" hint="The next thing that matters: an event soon, tonight's dinner, chores left, the weather." checked={look.glance !== false} onChange={set('glance')} />
        <Toggle label="Dock" checked={look.dock} onChange={set('dock')} />
        <Toggle label="Search" hint="Swipe down, or tap the dots, to search apps and everything in them." checked={look.search} onChange={set('search')} />
        <Toggle label="App Library" hint="A last page with every app, grouped." checked={look.library} onChange={set('library')} />

        <h3 className="sheet-sub">Clock screen</h3>
        <p className="sheet-note">For a wall display: the time, big, and two stacks of widgets that turn to what matters by the hour. Set it to show when the screen is left alone in Hive settings, or tap the clock on a tablet.</p>
        <div className="set-row stack"><span><b>Shows</b></span>
          <Seg label="Clock screen shows" value={rest.face} onChange={(v) => setRest({ face: v })} options={[['stacks', 'Clock and widgets'], ['clock', 'Clock only']]} /></div>
        <Toggle label="Red at night" hint="Dim red from 9 pm to 6 am, so it doesn't light up the room." checked={rest.night} onChange={(v) => setRest({ night: v })} />
        {rest.face === 'stacks' && [0, 1].map((n) => (
          <div className="set-row stack" key={n}>
            <span><b>{n === 0 ? 'First stack' : 'Second stack'}</b><small>{rest.slots[n]?.length ? rest.slots[n].map((w) => WIDGETS[w]?.label).filter(Boolean).join(', ') : 'Empty'}</small></span>
            <div className="chips" role="group" aria-label={`${n === 0 ? 'First' : 'Second'} stack widgets`}>
              {widgetIds.map((w) => (
                <button key={w} className="chip-btn" aria-pressed={!!rest.slots[n]?.includes(w)} onClick={() => toggleSlot(n, w)}>{WIDGETS[w].label}</button>
              ))}
            </div>
          </div>
        ))}
        {onShowClock && <button className="pill wide" onClick={onShowClock}>Show the clock screen now</button>}
      </div>
    </div>
  );
}

// Lamp colors: the icon keeps the hue and Hive sets how brightly it burns.
const SWATCHES = ['#2f7a4a', '#3d6b2f', '#9c3a5c', '#c2553a', '#0e7c7b', '#7a55c4', '#1f7fa6', '#2c5e9e', '#4b3b78', '#8e2f3c', '#355147', '#24292f', '#56606b', '#8e8e93'];

/** Rename an app and change its icon's color and glyph. Changes apply as you go. */
export function IconEditor({ id, layout, setLayout, onClose }) {
  const ref = useSheet(onClose);
  const custom = layout.custom || {};
  const now = appLook(id, custom);
  const base = CATALOG[id] || {};
  const [name, setName] = useState(custom[id]?.name || '');
  const patch = (p) => setLayout((l) => setCustom(l, id, p));

  return (
    <div className="scrim hive-layer see-through" onClick={onClose}>
      <div className="sheet-panel" role="dialog" aria-modal="true" aria-label={`Edit ${now.name} icon`} ref={ref} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head"><h2>Edit icon</h2><button className="pill" onClick={onClose}>Done</button></div>
        <div className="icon-preview"><AppIcon id={id} custom={custom} size={88} /><b>{now.name}</b></div>

        <label className="auth-form"><span className="field-label">Name</span>
          <input value={name} placeholder={base.name} maxLength={40}
            onChange={(e) => { setName(e.target.value); patch({ name: e.target.value }); }} />
        </label>

        <h3 className="sheet-sub">Color</h3>
        <div className="swatches">
          {SWATCHES.map((c) => (
            <button key={c} className={`swatch ${now.color.toLowerCase() === c ? 'on' : ''}`} style={{ background: c }} aria-label={`Color ${c}`} onClick={() => patch({ color: c })} />
          ))}
          <label className="swatch swatch-custom" aria-label="Pick any color">
            <input type="color" value={now.color} onChange={(e) => patch({ color: e.target.value })} />
          </label>
        </div>

        <h3 className="sheet-sub">Symbol</h3>
        <div className="glyph-grid">
          {Object.keys(GLYPHS).map((g) => {
            const G = GLYPHS[g];
            return (
              <button key={g} className={`glyph-pick ${now.glyph === g ? 'on' : ''}`} style={{ '--c': now.color }} aria-label={g} onClick={() => patch({ glyph: g })}>
                <G />
              </button>
            );
          })}
        </div>

        <button className="pill wide" onClick={() => { setName(''); patch(null); }} disabled={!custom[id]}>Reset to {base.name}’s own icon</button>
      </div>
    </div>
  );
}
