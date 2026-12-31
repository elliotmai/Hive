/**
 * How the home screen looks: wallpaper, icon size, grid density, and which
 * parts show. Saved per device (hive.look). Everything here is a choice the
 * person makes in Settings → Wallpaper & home screen.
 */
export const DEFAULT_LOOK = {
  wallpaper: 'city',
  dim: false,
  rain: true, // rain falling over the home screen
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
  // The painted walls from before the rain city (2026-12-31) all become the city.
  if (l.wallpaper && l.wallpaper !== 'photo' && !WALLPAPERS[l.wallpaper]) l.wallpaper = 'city';
  return l;
}

/**
 * Wallpapers: paintings of the rain city, in public/rain (NAME.webp, and
 * NAME-s.webp for the picker). `accent` is the color Hive's own chrome takes
 * from it (the dock, folders, page dots, tinted icons), like a phone matching
 * its colors to the wallpaper. `city` is the alley on a tall screen and the
 * rooftops on a wide one (--wall-city, hive.css). `photo` is the person's own
 * picture, stored separately (it's big), with its accent picked out when it
 * was chosen.
 */
const painting = (name, file, accent, at = 'center') => ({ name, accent, thumb: `center / cover url(/rain/${file}-s.webp)`, css: `${at} / cover no-repeat url(/rain/${file}.webp) #0f1f2b` });
export const WALLPAPERS = {
  city: { ...painting('Rain city', 'alley', '#5fd6d2'), css: 'var(--wall-city)' },
  alley: painting('The alley', 'alley', '#5fd6d2'),
  roofs: painting('Rooftops', 'roofs', '#5fa8d8', 'center bottom'),
  greenhouse: painting('Greenhouse', 'glass', '#6fcf9f'),
  clear: painting('Clear dusk', 'dusk', '#b08ae0'),
  mountain: painting('Mountain', 'path', '#7aa8e6'),
  tree: painting('Old tree', 'tree', '#5fc9b4'),
  plain: { name: 'Plain night', accent: '#5fd6d2', css: '#0f1f2b' },
};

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

/** The color Hive's chrome takes: from the wallpaper (or photo), or Hive's own aqua. */
export function accentFor(look, photo) {
  if (look.wallColor === false) return null;
  if (look.wallpaper === 'photo') return photo?.accent || null;
  return WALLPAPERS[look.wallpaper]?.accent || null;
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
