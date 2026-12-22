/**
 * Wren's house as a canvas scene: the pure parts (where the windows are, the sky by hour, which room is lit, camera math).
 * The drawing lives in wrenCanvasArt.js and the React wrapper in WrenCanvas.jsx. Display only: nothing here steers Wren.
 * World units are the scene's own: the house is about 400 wide and the ground line is y = 430.
 */
export const GROUND_Y = 430;

/** Where each room's window (or door, or porch) sits in the scene. Keys match ORDER/ROOMS in wrenHouseArt.js. */
export const WIN = {
  attic: { c: 1, x: 154, y: 150, r: 21 },
  lib: { x: 48, y: 216, w: 50, h: 60 },
  bed: { x: 129, y: 216, w: 50, h: 60 },
  study: { x: 210, y: 216, w: 50, h: 60 },
  living: { x: 44, y: 322, w: 80, h: 64 },
  hall: { x: 150, y: 332, w: 42, h: 98, door: 1 },
  kit: { x: 214, y: 326, w: 48, h: 56 },
  gar: { x: 296, y: 332, w: 80, h: 98, door: 1 },
  porch: { x: 104, y: 300, w: 106, h: 150, porch: 1 },
};

/** Soft lamp color per room (r,g,b). Pale and a little different each; never gold. */
export const TINT = {
  attic: '157,182,217', lib: '156,199,189', bed: '199,179,216', study: '185,180,221', living: '222,196,182',
  hall: '207,214,223', kit: '224,203,190', gar: '170,182,196', porch: '201,211,196',
};

/** Which room wins when two hit areas overlap. */
export const HIT_ORDER = ['hall', 'gar', 'attic', 'lib', 'bed', 'study', 'living', 'kit', 'porch'];

/* ---------- sky ---------- */
const KF = [[0, '#070b18', '#0d1530', '#17203a'], [5, '#0e1633', '#2a3358', '#5a5470'], [6.6, '#3d4f7e', '#b08892', '#e0b3a0'], [8.2, '#6a95bf', '#a3c3da', '#d4dedf'], [12, '#5788c0', '#8bb4d7', '#cddfe9'], [16.5, '#5b84b3', '#9fb2c5', '#dacdbf'], [18.4, '#364172', '#8a7090', '#d3917f'], [20, '#141a3a', '#2a2c55', '#5a4a69'], [22, '#0a0f22', '#111a38', '#1f2a4a'], [24, '#070b18', '#0d1530', '#17203a']];
const hx = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
export const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
export const rgb = (a) => `rgb(${a.map(Math.round).join(',')})`;
/** [top, middle, horizon] sky colors at an hour (0 to 24). */
export function skyAt(h) {
  let i = 0;
  while (i < KF.length - 2 && h >= KF[i + 1][0]) i++;
  const A = KF[i], B = KF[i + 1], t = (h - A[0]) / (B[0] - A[0]);
  return [1, 2, 3].map((k) => mix(hx(A[k]), hx(B[k]), t));
}
/** 0 at night to 1 at midday, smooth through dawn and dusk. */
export function daylight(h) {
  const s = Math.sin(((h - 6) / 12) * Math.PI);
  const d = Math.max(0, Math.min(1, s * 1.9 + 0.12));
  return d * d * (3 - 2 * d);
}
export function phaseWord(h) {
  if (h < 5) return 'night';
  if (h < 6.6) return 'before dawn';
  if (h < 8.2) return 'morning light';
  if (h < 16.5) return 'daytime';
  if (h < 18.4) return 'late afternoon';
  if (h < 20) return 'dusk';
  return 'night';
}
export function fmtHour(h) {
  h = ((h % 24) + 24) % 24;
  const H = Math.floor(h), M = Math.floor((h - H) * 60 + 0.0001);
  return `${H % 12 || 12}:${String(M).padStart(2, '0')} ${H < 12 ? 'AM' : 'PM'}`;
}
export const hourNow = (d = new Date()) => d.getHours() + d.getMinutes() / 60;

/* ---------- light ---------- */
/**
 * 0 to 1: how lit a room's window is. The room Wren is in is lit (a faint night-light if it is asleep); in the
 * evening a few lamps stay on; paused means the lights are down.
 */
export function lightOf(id, h, { at = null, asleep = false, paused = false } = {}) {
  if (paused) return id === 'bed' ? 0.12 : 0;
  if (at === id) return asleep ? 0.2 : 1;
  const hh = ((h % 24) + 24) % 24;
  let l = 0;
  if (hh >= 17 && hh < 22.5) l = { porch: 0.55, living: 0.25, lib: 0.2, study: 0.18, kit: 0.2 }[id] || 0;
  else if (hh >= 22.5 || hh < 3) l = { porch: 0.4 }[id] || 0;
  else if (hh < 6.2) l = id === 'porch' ? 0.35 : 0;
  if (id === 'porch') l = Math.max(l, hh >= 17 && hh < 23 ? 0.6 : hh < 6.2 ? 0.35 : 0);
  return l;
}

/* ---------- camera ---------- */
/** The home view: the whole house. { k: zoom, wx, wy: the world point at the center, rx, ry: where that sits on screen }. */
export function homeCam({ vw, vh, wide }) {
  const regTop = 150, regBot = vh - (wide ? 110 : 150);
  const k = Math.min((vw * (wide ? 0.52 : 1)) / (wide ? 420 : 400), (regBot - regTop) / (wide ? 470 : 500));
  return { k: Math.max(0.7, k), wx: wide ? 204 : 200, wy: wide ? 280 : 270, rx: wide ? vw * 0.57 : vw / 2, ry: (regTop + regBot) / 2 };
}
/** Zoomed on one room's window, in the part of the screen the sheet leaves free (above `sheetTop` on a phone, left of the panel on a laptop). */
export function roomCam({ room, vw, vh, wide, sheetTop }) {
  const w = WIN[room];
  let cx, cy, cw, ch;
  if (w.c) { cx = w.x; cy = w.y; cw = w.r * 2; ch = w.r * 2; } else { cx = w.x + w.w / 2; cy = w.y + w.h / 2; cw = w.w; ch = w.h; }
  if (w.porch) { cx = 158; cy = 370; cw = 110; ch = 170; }
  const regW = wide ? vw - 480 : vw, regTop = 56, regBot = wide ? vh - 60 : Math.max(160, sheetTop - 12);
  const k = Math.min((regW * 0.5) / cw, ((regBot - regTop) * 0.62) / ch, wide ? 2.5 : 3.4);
  return { k: Math.max(k, 1.2), wx: cx, wy: cy, rx: wide ? (vw - 480) / 2 : vw / 2, ry: (regTop + regBot) / 2 };
}
export const toWorld = (cam, x, y) => [cam.wx + (x - cam.rx) / cam.k, cam.wy + (y - cam.ry) / cam.k];

/** The room under a screen point, or null. Hit areas grow so they are always at least 44 px. */
export function hitRoom(cam, sx, sy) {
  const [x, y] = toWorld(cam, sx, sy);
  const pad = Math.max(0, 22 / cam.k);
  for (const id of HIT_ORDER) {
    const w = WIN[id];
    const ok = w.c ? Math.hypot(x - w.x, y - w.y) < w.r + pad : x >= w.x - pad && x <= w.x + w.w + pad && y >= w.y - pad && y <= w.y + w.h + pad;
    if (ok) return id;
  }
  return null;
}
