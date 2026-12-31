import { createContext, useContext, useEffect, useState } from 'react';
import { APP_KEY } from '@/config/app';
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

/**
 * Fridge Board's light/dark theme: system default, user-toggleable, persisted.
 * Hive itself is always the rain city at night, so the page always carries
 * `dark`; the board follows `board-dark` (styles/board-tokens.css).
 * `theme` is what the person picked; `night` (an hour, or null) also goes dark
 * from that hour until 6 AM on this device; `dark` is what is showing now.
 */
export function ThemeProvider({ children }) {
  const [theme, setTheme] = useState(getInitialTheme);
  const [night, setNight] = useState(getInitialNight);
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

  useEffect(() => {
    document.documentElement.classList.add('dark');
    document.documentElement.classList.toggle('board-dark', dark);
  }, [dark]);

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
    <ThemeContext.Provider value={{ theme, setTheme, toggle, night, setNight, dark }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within <ThemeProvider>');
  return ctx;
}
