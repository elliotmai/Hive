import { THEMES, themeId } from './themes.js';

/**
 * How the home screen looks: wallpaper, icon size, grid density, and which
 * parts show. Saved per device (hive.look). Everything here is a choice the
 * person makes in Settings → Theme & home screen.
 */
export const DEFAULT_LOOK = {
  theme: 'classic', // themes.js
  wallpaper: 'own', // the theme's own, or one of WALLPAPERS, or 'photo'
  dim: false,
  rain: true, // what moves over a painted world's home screen: rain, fireflies, bubbles, snow
  iconSize: 'm', // s | m | l
  labels: true,
  cols: 'auto', // auto | 4 | 5 | 6 | 7 | 8
  dock: true,
  library: true,
  badges: true,
  badgeStyle: 'count', // count | dot
  iconStyle: 'color', // color | dark | tinted
  wallColor: true, // Hive's dock, folders and dots take their color from the wallpaper
  density: 'roomy', // roomy | compact
  glance: true, // the line under the clock
  rest: null, // the clock screen (ClockScreen.jsx DEFAULT_REST until changed)
  search: true,
  inside: true, // open apps inside Hive (false: every app in its own tab)
  external: {}, // app id → true: its own tab; false: inside Hive (see opensInTab)
  home: null, // 'map' | 'icons'; null: the icon pages (homeStyle)
};

/**
 * Which home this screen shows: the Hive map (HiveMap.jsx) or the icon pages
 * (Home.jsx). Unset, a screen that opens to Fridge Board or drifts back to it
 * (the fridge tablet) keeps the icons; everything else gets the map.
 */
export function homeStyle(look, fridge = false) { // eslint-disable-line no-unused-vars
  if (look.home === 'map' || look.home === 'icons') return look.home;
  return 'icons'; // Eli, 2026-12-20: the icon home is the default everywhere again
}

/**
 * A look saved before the switch to American spelling used `wallColour` and
 * the icon style 'colour'. Read those as their new names so nobody's choice
 * is lost.
 */
export function fromSaved(saved) {
  const l = { ...(saved || {}) };
  if ('wallColour' in l) {
    if (!('wallColor' in l)) l.wallColor = l.wallColour;
    delete l.wallColour;
  }
  if (l.iconStyle === 'colour') l.iconStyle = 'color';
  // Before there were themes to pick (2026-12-31), the test Hive was all Rain City: a painting there means that theme.
  if (!l.theme && WALLPAPERS[l.wallpaper]?.group === 'rain') { l.theme = 'rain'; if (l.wallpaper === 'city') l.wallpaper = 'own'; }
  if (l.theme) l.theme = themeId(l.theme);
  if (l.wallpaper && l.wallpaper !== 'photo' && l.wallpaper !== 'own' && !WALLPAPERS[l.wallpaper]) l.wallpaper = 'own';
  return l;
}

/** Every wallpaper, by group, for the picker. */
export const WALL_GROUPS = [['paint', 'Flat paint'], ['rain', 'Rain City'], ['worlds', 'Other worlds']];

const honeycomb = (stroke, opacity) => `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='56' height='97' viewBox='0 0 56 97'%3E%3Cpath d='M28 0l28 16v32L28 64 0 48V16zM28 64l28 16v32L28 128 0 112V80z' fill='none' stroke='%23${stroke}' stroke-opacity='${opacity}' stroke-width='1.4'/%3E%3C/svg%3E")`;
const paint = (name, accent, css, dark) => ({ group: 'paint', name, accent, css, ...(dark ? { dark } : {}) });
const painting = (name, file, accent, at = 'center') => ({ group: 'rain', name, accent, dark: true, painted: true, thumb: `center / cover url(/rain/${file}-s.webp)`, css: `${at} / cover no-repeat url(/rain/${file}.webp) #0f1f2b` });
/**
 * Wallpapers. `dark` means light text reads better on it (labels turn white); `follows` that it is
 * the page's own color, so labels follow the theme. `accent` is the color Hive's own chrome takes from it
 * (the dock, folders, page dots, tinted icons), like a phone matching its colors to the
 * wallpaper. Paintings live in public/rain (NAME.webp, and NAME-s.webp for the picker). `photo` is the
 * person's own picture, stored separately (it's big), with its accent picked out when it was
 * chosen; `own` is whatever the theme brings (wallOf). Keys stay the same so saved choices carry over.
 */
export const WALLPAPERS = {
  honey: { ...paint('Limewash', '#8a5a00', 'var(--bg)'), follows: true },
  comb: paint('Honeycomb', '#a8741c', `${honeycomb('8a5a00', '.16')}, #efe6cf`),
  meadow: paint('Pasture', '#4d7a3c', '#cfdcc4'),
  sand: paint('Oat', '#94703f', '#e6dccb'),
  ocean: paint('Pond', '#4b98aa', '#1e4652', true),
  barn: paint('Barn', '#c0604a', '#6e2a22', true),
  dusk: paint('Slate', '#7a90a6', '#36414c', true),
  night: paint('Night', '#6f8fa8', `${honeycomb('ffffff', '.05')}, #131a20`, true),
  plain: { ...paint('Plain', '#8a5a00', 'var(--surface)'), follows: true },
  city: { ...painting('Rain city', 'alley', '#5fd6d2'), css: 'var(--wall-rain)' },
  alley: painting('The alley', 'alley', '#5fd6d2'),
  roofs: painting('Rooftops', 'roofs', '#5fa8d8', 'center bottom'),
  greenhouse: painting('Greenhouse', 'glass', '#6fcf9f'),
  clear: painting('Clear dusk', 'dusk', '#b08ae0'),
  mountain: painting('Mountain', 'path', '#7aa8e6'),
  tree: painting('Old tree', 'tree', '#5fc9b4'),
  ink: { group: 'rain', name: 'Plain night', accent: '#5fd6d2', dark: true, css: '#0f1f2b' },
  ranch: { ...painting('Firefly ranch', 'ranch', '#8fcf6f'), group: 'worlds', css: 'var(--wall-ranch)' },
  sea: { ...painting('Deep sea', 'sea', '#5fb8e6'), group: 'worlds', css: 'var(--wall-sea)' },
  snow: { ...painting('Snow village', 'snow', '#a9a4f0'), group: 'worlds', css: 'var(--wall-snow)' },
};
const WORLD_WALL = { rain: 'city', ranch: 'ranch', sea: 'sea', snow: 'snow' };

/** The wall showing now: { css, dark, painted, accent }. `dark` is whether the theme itself is (Hive in the dark, say). */
export function wallOf(look, photo, dark) {
  const t = THEMES[look.theme] || THEMES.classic;
  if (look.wallpaper === 'photo' && photo) return { css: `center / cover no-repeat url(${photo.dataUrl})`, dark: !!photo.dark, accent: photo.accent || null };
  const w = WALLPAPERS[look.wallpaper];
  // A painted world is always night with light words, so a light wall doesn't go with it.
  if (w && !(t.world && !w.dark)) return { ...w, dark: w.follows ? dark : !!w.dark };
  if (t.world) return WALLPAPERS[WORLD_WALL[look.theme]];
  return { css: 'var(--theme-wall, var(--bg))', dark, accent: look.theme === 'classic' ? WALLPAPERS.honey.accent : t.vars['--honey'] };
}

/** The wallpapers to offer with a theme, by group. */
export function wallsFor(look) {
  const night = !!THEMES[look.theme]?.world;
  return WALL_GROUPS.map(([g, name]) => [name, Object.entries(WALLPAPERS).filter(([, w]) => w.group === g && (!night || w.dark))]).filter(([, list]) => list.length);
}

export const ICON_PX = { s: 52, m: 60, l: 70 };

/** Columns for this width: the person's choice, or a phone-like 4 up to 8 on a wide tablet. */
export function columnsFor(width, look) {
  if (look.cols !== 'auto') return Number(look.cols);
  const per = ({ s: 84, m: 96, l: 112 }[look.iconSize] || 96) * (width >= 1000 ? 1.3 : 1);
  return Math.max(4, Math.min(8, Math.floor(width / per)));
}

/** Icon size for this width: bigger on tablets, bigger again on a wall display read from across the room. */
export const iconPx = (width, look) => ICON_PX[look.iconSize] + (width >= 1000 ? 28 : width >= 760 ? 8 : 0);

/** One grid row: the icon, its label (if shown, it grows with the icon), and the gap. Compact rows close the gap. */
export const rowPx = (icon, look) => icon + (look.labels ? Math.round(icon * 0.3) + 4 : 8) + (look.density === 'compact' ? 0 : 8) + (look.density === 'compact' ? -Math.round(icon * 0.08) : 0);

/**
 * The home grid for a screen: columns, rows and icon size. Columns and rows
 * depend only on the screen's size class (and the person's column choice),
 * never on exact pixels, so the same layout lands on the same pages on every
 * load, with or without a browser bar, a dock, or a keyboard. What changes
 * with the pixels is only how big the icons are, shrunk until a row fits.
 * A screen too short for its rows (a phone turned sideways) drops rows.
 */
export const MIN_ROW = 60;
export function gridFor(width, height, look) {
  const inner = Math.max(0, height - 16);
  const cols = look.cols !== 'auto' && Number(look.cols) ? Number(look.cols) : width < 600 ? 4 : width < 900 ? 6 : 8;
  const tall = height > width;
  let rows = cols <= 4 ? 6 : cols <= 6 ? (tall ? 7 : 5) : 5;
  rows = Math.max(1, Math.min(rows, Math.floor(inner / MIN_ROW) || 1));
  const rowH = inner / rows;
  let icon = iconPx(width, look);
  while (icon > 36 && rowPx(icon, look) > rowH) icon -= 2;
  return { cols, rows, icon };
}

/** The color Hive's chrome takes: from the wallpaper (or photo), or the theme's own. */
export function accentFor(look, photo) {
  return look.wallColor === false ? null : wallOf(look, photo, false).accent;
}

/**
 * Shrink a photo the person picked to a wallpaper-sized JPEG data URL, and
 * work out whether it's dark (so labels can turn white). Big photos would
 * overflow browser storage; this keeps them to a few hundred KB.
 */
export async function photoToWallpaper(file, max = 1600) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const px = ctx.getImageData(0, 0, c.width, c.height).data;
    let sum = 0, n = 0;
    const hues = new Array(12).fill(null).map(() => ({ n: 0, r: 0, g: 0, b: 0 }));
    for (let i = 0; i < px.length; i += 4 * 97) {
      const r = px[i], g = px[i + 1], b = px[i + 2];
      sum += 0.2126 * r + 0.7152 * g + 0.0722 * b; n++;
      // Bucket the colorful pixels by hue; the biggest bucket is the photo's color.
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (mx - mn < 40 || mx < 50) continue;
      const h = mx === r ? ((g - b) / (mx - mn) + 6) % 6 : mx === g ? (b - r) / (mx - mn) + 2 : (r - g) / (mx - mn) + 4;
      const bucket = hues[Math.floor(h * 2) % 12];
      bucket.n++; bucket.r += r; bucket.g += g; bucket.b += b;
    }
    const top = hues.reduce((a, b) => (b.n > a.n ? b : a));
    const hex = (v) => Math.round(v).toString(16).padStart(2, '0');
    const accent = top.n > 8 ? `#${hex(top.r / top.n)}${hex(top.g / top.n)}${hex(top.b / top.n)}` : null;
    return { dataUrl: c.toDataURL('image/jpeg', 0.82), dark: sum / n < 140, accent };
  } finally {
    URL.revokeObjectURL(url);
  }
}
