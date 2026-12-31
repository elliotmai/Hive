/**
 * Hive's themes, by category. Picked per device in Settings → Theme & home screen
 * (hive.look.theme) and followed by every app in Hive's frames; the household screens' TV has
 * its own, picked from a phone (Settings → Household screen).
 *
 * Two families share the same screens (styles/tokens.css):
 *   flat(…)   the original Hive's shapes in other colors, type and corners
 *   world(…)  a painting behind everything, lamps for icons, always night
 * Each is a handful of colors; the rest of the tokens are worked out from them. `themes.test.js`
 * holds every one to readable contrast. To add one: add it here, nothing else (a world also needs
 * a tall and a wide painting in public/rain).
 */
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const toHex = (c) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
/** `a` moved `k` of the way to `b`. */
export const mix = (a, b, k) => { const x = hex(a), y = hex(b); return toHex(x.map((v, i) => v + (y[i] - v) * k)); };
const rgb = (h) => hex(h).join(', ');
const lum = (h) => hex(h).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
/** WCAG contrast between two colors, 1 to 21. */
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

/** A flat theme: the original's shapes in these colors. `rail` is the laptop sidebar. */
function flat({ bg, surface, ink, accent, dark = false, rail = null, muted, line, wall, vars = {} }) {
  const deep = dark ? '#000000' : ink;
  const side = rail || mix(bg, '#000000', dark ? 0.32 : 0.78);
  const sideInk = contrast('#ffffff', side) > 4.5 ? '#ffffff' : '#000000';
  const on = contrast('#ffffff', accent) > contrast(dark ? bg : ink, accent) ? '#ffffff' : mix(dark ? bg : ink, '#000000', 0.4);
  return {
    '--bg': bg, '--surface': surface, '--card': surface, '--water': mix(bg, deep, dark ? 0.2 : 0.06), '--sunken': mix(bg, deep, dark ? 0.24 : 0.07), '--ink': ink,
    '--muted': muted || mix(ink, surface, 0.26), '--line': line || mix(surface, ink, dark ? 0.24 : 0.2),
    '--honey': accent, '--on': on, '--t-on-app': on,
    '--badge-bg': ink, '--badge-fg': surface, '--t-app': accent,
    '--t-rail': side, '--t-rail-hover': mix(side, sideInk, 0.09), '--t-rail-on': mix(side, sideInk, 0.18), '--t-rail-ink': sideInk,
    '--t-rail-muted': mix(sideInk, side, 0.28), '--t-rail-line': mix(side, sideInk, 0.18),
    ...(wall ? { '--theme-wall': wall } : {}),
    ...vars,
  };
}

/** A painted world. `lamp` is what burns (icons, the main button), `glow` what glows (search, focus), `sign` the chosen tab. */
function world({ bg, surface, ink, muted, line, glow, lamp, sign, neon, tall, wide, curtain, shelf, vars = {} }) {
  const night = mix(bg, '#000000', 0.26);
  return {
    '--bg': bg, '--surface': surface, '--card': mix(surface, ink, 0.01), '--water': night, '--sunken': night, '--ink': ink, '--muted': muted, '--line': line,
    '--honey': glow, '--on': mix(bg, '#000000', 0.2), '--badge-bg': ink, '--badge-fg': bg,
    '--scrim': `rgba(${rgb(mix(bg, '#000000', 0.55))}, .68)`,
    '--farm-zone': mix(bg, '#7fe0b0', 0.12), '--kitchen-zone': mix(bg, '#ff9db5', 0.12), '--ahead-zone': mix(bg, '#9cc4ff', 0.12),
    '--lantern': lamp, '--lantern-pale': mix(lamp, '#ffffff', 0.6), '--lantern-core': mix(lamp, '#ffffff', 0.72), '--lantern-mid': mix(lamp, '#ffffff', 0.26),
    '--lantern-deep': mix(lamp, '#000000', 0.08), '--lantern-rgb': rgb(lamp), '--on-lantern': mix(lamp, '#000000', 0.82),
    '--neon': neon, '--neon-rgb': rgb(neon), '--sign': sign, '--panel': `rgba(${rgb(mix(bg, '#000000', 0.08))}, .92)`,
    '--night': rgb(night), '--shade': rgb(mix(bg, '#000000', 0.62)), '--hair-rgb': rgb(muted),
    '--btn': mix(surface, ink, 0.07), '--btn-hover': mix(surface, ink, 0.16), '--well': night, '--sheet': mix(bg, surface, 0.45), '--menu': mix(bg, surface, 0.7),
    '--glow': glow, '--glow-rgb': rgb(glow), '--on-glow': mix(glow, '#000000', 0.84),
    '--shelf-1': rgb(shelf), '--shelf-2': rgb(mix(shelf, '#000000', 0.45)), '--shelf-rim': mix(shelf, '#ffffff', 0.14),
    '--curtain-1': mix(curtain, '#000000', 0.26), '--curtain-2': curtain, '--curtain-3': mix(curtain, '#ffffff', 0.09),
    '--t-rail': mix(bg, '#000000', 0.06), '--t-rail-hover': mix(bg, ink, 0.09), '--t-rail-on': mix(bg, ink, 0.17), '--t-rail-ink': ink, '--t-rail-muted': muted, '--t-rail-line': mix(bg, ink, 0.13),
    '--wall-tall': `url(${tall})`, '--wall-wide': `url(${wide})`, '--world-place': `url(${tall})`, '--place-map': `url(${wide})`,
    ...vars,
  };
}

export const CATEGORIES = [
  ['original', 'The original'],
  ['worlds', 'Painted worlds'],
  ['colors', 'All one color'],
  ['playful', 'Playful'],
  ['clear', 'Easy to read'],
];

const lines = (color, gap, bg) => `linear-gradient(${color} 1px, transparent 1px) 0 0 / ${gap}px ${gap}px, linear-gradient(90deg, ${color} 1px, transparent 1px) 0 0 / ${gap}px ${gap}px, ${bg}`;
const dots = (color, gap, r, bg) => `radial-gradient(circle, ${color} ${r}px, transparent ${r + 0.6}px) 0 0 / ${gap}px ${gap}px, ${bg}`;
const SQUARE = { '--r-xs': '2px', '--r-sm': '3px', '--r-md': '3px', '--r-lg': '4px', '--r-icon': '4px' };

/** `dark: null` follows the light or dark setting; `move` names what moves over the home screen. */
export const THEMES = {
  classic: { name: 'Hive', hint: 'Light or dark, as always', category: 'original', dark: null, vars: {} },

  // Rain City's own values are the defaults in tokens.css.
  rain: { name: 'Rain City', category: 'worlds', world: 'rain', move: 'Rain on the glass', thumb: '/rain/alley-s.webp', vars: {} },
  ranch: {
    name: 'Firefly Ranch', category: 'worlds', world: 'fireflies', move: 'Fireflies', thumb: '/rain/ranch-s.webp',
    vars: world({
      bg: '#13241f', surface: '#1c342c', ink: '#f4f6ec', muted: '#b9cdbb', line: '#35523f', glow: '#c4f28a', lamp: '#ff8d6b', sign: '#3a1a22', neon: '#ff7f8f',
      tall: '/rain/ranch.webp', wide: '/rain/ranch-wide.webp', curtain: '#6b2a26', shelf: '#5a332c',
    }),
  },
  sea: {
    name: 'Deep Sea', category: 'worlds', world: 'bubbles', move: 'Bubbles', thumb: '/rain/sea-s.webp',
    vars: world({
      bg: '#0b1d3a', surface: '#13305a', ink: '#eef6ff', muted: '#a9c6e6', line: '#2a4b7a', glow: '#7ff0d8', lamp: '#ff8f9c', sign: '#2a1650', neon: '#b58cff',
      tall: '/rain/sea.webp', wide: '/rain/sea-wide.webp', curtain: '#17508a', shelf: '#4a3a6e',
    }),
  },
  snow: {
    name: 'Snow Village', category: 'worlds', world: 'snow', move: 'Falling snow', thumb: '/rain/snow-s.webp',
    vars: world({
      bg: '#1c1d3a', surface: '#2a2b52', ink: '#f6f4ff', muted: '#c2c1e2', line: '#45467a', glow: '#9fe8ff', lamp: '#ff9a7a', sign: '#40173c', neon: '#ff8ac0',
      tall: '/rain/snow.webp', wide: '/rain/snow-wide.webp', curtain: '#7a2b45', shelf: '#4d3450',
    }),
  },

  blueprint: {
    name: 'Blueprint', category: 'colors', dark: true,
    vars: flat({ bg: '#17398c', surface: '#1f469f', ink: '#ffffff', muted: '#d3e0ff', accent: '#ffffff', dark: true, rail: '#0f2a6b', wall: lines('rgba(255, 255, 255, .13)', 28, '#17398c'), vars: { ...SQUARE, '--late': '#ffc2bb', '--farm': '#a8f0c0', '--ok': '#a8f0c0', '--kitchen': '#ffc4d8', '--ahead': '#c5dcff', '--warn': '#ffd0ad', '--farm-zone': '#1b4a86', '--kitchen-zone': '#33408f', '--ahead-zone': '#1f4ba8' } }),
  },
  barn: {
    name: 'Barn Red', category: 'colors', dark: true,
    vars: flat({ bg: '#6b231d', surface: '#7e2e27', ink: '#fff4ef', muted: '#f3cdc3', accent: '#ffd9cc', dark: true, rail: '#471410', vars: { '--late': '#ffd0c8', '--farm': '#b6efc4', '--ok': '#b6efc4', '--kitchen': '#ffc9d9', '--ahead': '#cfe0ff', '--warn': '#ffd2b0', '--farm-zone': '#5c3a26', '--kitchen-zone': '#762a36', '--ahead-zone': '#5a3141' } }),
  },
  prairie: {
    name: 'Prairie', category: 'colors',
    vars: flat({ bg: '#bcd79a', surface: '#e6f2d5', ink: '#1a2c12', muted: '#3f5434', accent: '#245a16', rail: '#24421a', vars: { '--farm': '#24602f', '--ok': '#24602f', '--ahead': '#24508a', '--kitchen': '#8a2c4c', '--late': '#a11d17', '--warn': '#714700' } }),
  },
  bluebonnet: {
    name: 'Bluebonnet', category: 'colors',
    vars: flat({ bg: '#b9c1f5', surface: '#e8ebff', ink: '#1a1d4a', muted: '#444a82', accent: '#3b3fb0', rail: '#272a72', vars: { '--farm': '#175030', '--ok': '#175030', '--ahead': '#25439a', '--kitchen': '#8a2c5c', '--late': '#971825', '--warn': '#6f4400' } }),
  },
  flamingo: {
    name: 'Flamingo', category: 'colors',
    vars: flat({ bg: '#ffb3c4', surface: '#ffe6ec', ink: '#451226', muted: '#7a3c52', accent: '#99164a', rail: '#7a1d42', vars: { '--farm': '#1f5f3c', '--ok': '#1f5f3c', '--ahead': '#24427f', '--kitchen': '#8f1a48', '--late': '#9a1212', '--warn': '#7a4300' } }),
  },

  arcade: {
    name: 'Arcade', category: 'playful', dark: true, font: 'Pixelify+Sans:wght@400..700',
    vars: flat({
      bg: '#170b2e', surface: '#26154a', ink: '#f3edff', muted: '#c3b2ec', line: '#4d3390', accent: '#4dffb0', dark: true, rail: '#0e0620',
      wall: `linear-gradient(rgba(0, 0, 0, .22) 50%, transparent 50%) 0 0 / 100% 4px, ${lines('rgba(124, 77, 255, .22)', 32, '#170b2e')}`,
      vars: { ...SQUARE, '--font-head': '"Pixelify Sans", var(--font)', '--font-clock': '"Pixelify Sans", var(--font)', '--font-num': '"Pixelify Sans", var(--font)', '--edge': '2px solid #7c4dff', '--late': '#ff8a9c', '--kitchen': '#ff8ad0', '--ahead': '#7fd0ff', '--farm': '#4dffb0', '--ok': '#4dffb0', '--warn': '#ffac7a' },
    }),
  },
  comic: {
    name: 'Comic Book', category: 'playful', font: 'Bangers&family=Comic+Neue:wght@700',
    vars: flat({
      bg: '#8fd6ff', surface: '#ffffff', ink: '#15141c', muted: '#474656', line: '#15141c', accent: '#a3102a', rail: '#c41c36',
      wall: dots('rgba(20, 90, 190, .32)', 14, 3, '#8fd6ff'),
      vars: { '--font': '"Comic Neue", "Comic Sans MS", system-ui, sans-serif', '--font-head': 'Bangers, var(--font)', '--font-clock': 'Bangers, var(--font)', '--font-num': '"Comic Neue", var(--font)', '--edge': '3px solid #15141c', '--lift': '5px 5px 0 #15141c', '--r-md': '10px', '--r-lg': '12px', '--t-rail-muted': '#ffe1e5', '--farm': '#175030', '--ok': '#175030', '--late': '#971825', '--warn': '#6a4300' },
    }),
  },
  news: {
    name: 'Newspaper', category: 'playful', font: 'Playfair+Display:wght@700..900&family=Source+Serif+4:wght@400..800',
    vars: flat({
      bg: '#dfe1e0', surface: '#f3f4f3', ink: '#111111', muted: '#4a4a4a', line: '#8f9291', accent: '#111111', rail: '#111111',
      vars: { ...SQUARE, '--font': '"Source Serif 4", Georgia, serif', '--font-head': '"Playfair Display", Georgia, serif', '--font-clock': '"Playfair Display", Georgia, serif', '--font-num': 'var(--font)', '--edge': '1px solid #111111', '--icon-tone': 'grayscale(1)' },
    }),
  },

  clearlight: {
    name: 'High contrast light', category: 'clear',
    vars: flat({ bg: '#ffffff', surface: '#ffffff', ink: '#000000', muted: '#1f1f1f', line: '#000000', accent: '#0033a0', rail: '#000000', vars: { '--sunken': '#e6e6e6', '--edge': '2px solid #000000', '--farm': '#004d1f', '--ok': '#004d1f', '--ahead': '#0033a0', '--kitchen': '#7a0038', '--late': '#99000d', '--warn': '#5c3000', '--t-rail-muted': '#ffffff' } }),
  },
  cleardark: {
    name: 'High contrast dark', category: 'clear', dark: true,
    vars: flat({ bg: '#000000', surface: '#000000', ink: '#ffffff', muted: '#ededed', line: '#ffffff', accent: '#7ff0ff', dark: true, rail: '#000000', vars: { '--sunken': '#1f1f1f', '--edge': '2px solid #ffffff', '--farm': '#8dffb0', '--ok': '#8dffb0', '--ahead': '#a9ccff', '--kitchen': '#ffb0cf', '--late': '#ffb3ad', '--warn': '#ffc79a', '--t-rail-muted': '#ffffff', '--t-rail-line': '#ffffff' } }),
  },
};

export const themeId = (id) => (Object.hasOwn(THEMES, id ?? '') ? id : 'classic');
export const isWorldTheme = (id) => !!THEMES[themeId(id)].world;

/** The theme to put on the page (shell/theme.js applyTheme). `dark` is the light or dark setting, for themes that follow it. */
export function themeFor(id, dark = false) {
  const key = themeId(id);
  const t = THEMES[key];
  return { id: key, world: t.world || null, dark: t.world ? true : t.dark === null ? !!dark : !!t.dark, vars: t.vars, font: t.font || null };
}

/** The same theme for an app at another address: Hive's own pictures by their full address. */
export function themeForFrame(theme, origin) {
  const vars = { ...theme.vars };
  for (const k of Object.keys(vars)) vars[k] = vars[k].replace(/url\(\//g, `url(${origin}/`);
  return { ...theme, vars };
}

/** What the TV can show: the original (its solar system in space) and the painted worlds. */
export const TV_THEMES = ['classic', ...Object.keys(THEMES).filter((id) => THEMES[id].world)];
