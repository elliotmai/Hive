import { useSyncExternalStore } from 'react';

/**
 * Putting a theme on the page. The themes themselves are Hive's (src/hive/themes.js); this is
 * the part Hive and the apps in its frames share: Hive applies the one that was picked and
 * hands it to each framed app ({ type: 'hive:theme' }, bridge.js), which applies the same.
 *
 * A theme on the page:
 *   data-theme   its id
 *   data-world   only for a painted world: what falls or drifts there (rain, fireflies…).
 *                Styles for the painted worlds start with :root[data-world], the original
 *                look's with :root:not([data-world]).
 *   .dark        light text on dark
 *   its own values for the design tokens (styles/tokens.css), and a web font if it needs one
 */
export const PLAIN = { id: 'classic', world: null, dark: false, vars: {}, font: null };

let current = PLAIN;
let put = []; // the tokens the current theme set, to take off for the next one
const listeners = new Set();

const root = () => document.documentElement;
const FONT = /^[A-Za-z0-9+:;,@.&=-]{1,300}$/; // the part after css2?family=

/** A theme from outside (a message, storage): only the parts we know, or null. */
export function readTheme(t) {
  if (!t || typeof t !== 'object' || typeof t.id !== 'string') return null;
  const vars = {};
  for (const [k, v] of Object.entries(t.vars || {})) if (/^--[a-z0-9-]+$/.test(k) && typeof v === 'string' && v.length < 2000) vars[k] = v;
  return {
    id: t.id.replace(/[^a-z0-9-]/g, ''), world: /^[a-z]+$/.test(t.world || '') ? t.world : null, dark: !!t.dark, vars,
    font: typeof t.font === 'string' && FONT.test(t.font) ? t.font : null,
  };
}

export function applyTheme(theme) {
  const t = readTheme(theme) || PLAIN;
  const el = root();
  for (const k of put) if (!(k in t.vars)) el.style.removeProperty(k);
  put = Object.keys(t.vars);
  for (const k of put) el.style.setProperty(k, t.vars[k]);
  el.dataset.theme = t.id;
  if (t.world) el.dataset.world = t.world; else delete el.dataset.world;
  el.classList.toggle('dark', t.dark || !!t.world);
  if (t.font) {
    const href = `https://fonts.googleapis.com/css2?family=${t.font}&display=swap`;
    let link = document.getElementById('theme-font');
    if (!link) { link = Object.assign(document.createElement('link'), { id: 'theme-font', rel: 'stylesheet' }); document.head.append(link); }
    if (link.getAttribute('href') !== href) link.setAttribute('href', href);
  }
  current = t;
  // The browser's own bar takes the page's color.
  const bg = getComputedStyle(el).getPropertyValue('--bg').trim();
  if (bg) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg);
  for (const f of listeners) f();
  return t;
}

export const currentTheme = () => current;
export const onTheme = (f) => { listeners.add(f); return () => listeners.delete(f); };

/** Is a painted world showing (Rain City and its kin), not the original look or a flat color? */
export const isWorld = () => !!current.world;
export const useWorld = () => useSyncExternalStore(onTheme, isWorld, () => false);
/** The theme on the page; the same object until it changes. */
export const useHiveTheme = () => useSyncExternalStore(onTheme, currentTheme, currentTheme);
