import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { APP_KEY } from '@/config/app';
import { fromSaved } from '@/hive/look';
import { applyTheme } from '@/hive/shell/theme';
import { themeFor } from '@/hive/themes';
import { isNight } from './night';

const STORAGE_KEY = `${APP_KEY}.theme`;
const NIGHT_KEY = `${APP_KEY}.themeNight`;
const ThemeContext = createContext(null);

function getInitialTheme() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    /* ignore */
  }
  const prefersDark =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  return prefersDark ? 'dark' : 'light';
}

function getInitialNight() {
  try {
    const n = Number.parseInt(localStorage.getItem(NIGHT_KEY), 10);
    return Number.isInteger(n) && n >= 0 && n < 24 ? n : null;
  } catch {
    return null;
  }
}

/** The Hive theme this device picked (hive.look, which Hive.jsx keeps), so the first paint is already in it. */
function getInitialHiveTheme() {
  try { return fromSaved(JSON.parse(localStorage.getItem(`${APP_KEY}.hive.look`))).theme || 'classic'; } catch { return 'classic'; }
}

/**
 * What the page looks like: Hive's theme (hive/themes.js), and light or dark.
 * `theme` is light or dark as picked, by the system until then; `night` (an hour, or null) also goes dark
 * from that hour until 6 AM on this device; `dark` is what that comes to now. The original Hive and Fridge
 * Board follow it; the other themes bring their own, and leave it to the board (`board-dark`).
 * `hiveTheme` is the theme's id, `page` the theme as applied (shell/theme.js).
 */
export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(getInitialTheme);
  const [night, setNight] = useState(getInitialNight);
  const [hiveTheme, setHiveTheme] = useState(getInitialHiveTheme);
  const [hour, setHour] = useState(() => new Date().getHours());

  useEffect(() => {
    if (night === null) return undefined;
    const tick = () => setHour(new Date().getHours());
    tick();
    const id = setInterval(tick, 60_000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', tick); };
  }, [night]);

  const dark = theme === 'dark' || (night !== null && isNight(hour, night));

  const page = useMemo(() => themeFor(hiveTheme, dark), [hiveTheme, dark]);
  useLayoutEffect(() => { document.documentElement.classList.toggle('board-dark', dark); }, [dark]);
  useLayoutEffect(() => {
    applyTheme(page);
    const el = document.documentElement;
    el.style.removeProperty('background'); // index.html's first color: the page has its own now
    try { localStorage.setItem(`${APP_KEY}.pageColor`, getComputedStyle(el).getPropertyValue('--bg').trim()); } catch { /* no storage */ }
  }, [page]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, theme);
      if (night === null) localStorage.removeItem(NIGHT_KEY);
      else localStorage.setItem(NIGHT_KEY, String(night));
    } catch {
      /* ignore */
    }
  }, [theme, night]);

  const toggle = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'));

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggle, night, setNight, dark, hiveTheme, setHiveTheme, page }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within <ThemeProvider>');
  return ctx;
}
