// The Job Search trail: pure geometry and layout (no DOM), shared by the canvas scene and the tokens.
// The trail climbs from the bottom (Interested) to the summit (Offer). Each stop has a name pill on the
// trail and a row of up to four tokens above it.

export const STOP_LANES = ['interested', 'applied', 'interview', 'offer'];
export const STOP_AT = [0.07, 0.35, 0.63, 0.9];
export const TOKEN = 48;
export const PITCH = 54; // distance between token centers in a row
export const MAX_ROW = 4; // tokens (or 3 plus a "+N") in a row

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** The trail for a W by H area: centerline P(t), half width w(t), the four stops, and whether names fit under tokens. */
export function trailGeom(W, H) {
  const wide = W >= 720;
  const cx = W * 0.5;
  const amp = Math.min(wide ? W * 0.16 : W * 0.26, 190);
  const hb = H * 0.86;
  const ht = H * 0.28;
  const sc = clamp(H / 700, 0.8, 1.25);
  const P = (t) => ({ x: cx + amp * (1 - 0.3 * t) * Math.sin(6.2832 * 1.1 * t + 0.5), y: hb - t * (hb - ht) });
  const w = (t) => (25 - 19 * Math.pow(t, 0.85)) * sc;
  const stops = STOP_AT.map(P);
  const gap = (hb - ht) * (STOP_AT[1] - STOP_AT[0]); // vertical space between stops
  const names = gap >= 99;
  return { W, H, cx, amp, hb, ht, sc, P, w, stops, gap, names, rowDy: names ? 58 : 44, wide };
}

/** How many of `n` applications show as tokens, and whether the rest hide behind a "+N". */
export function visibleCount(n) {
  return n <= MAX_ROW ? { show: n, more: 0 } : { show: MAX_ROW - 1, more: n - (MAX_ROW - 1) };
}

/** Token centers for one stop: a row above the stop, kept on screen. `n` applications. */
export function rowSlots(n, stop, g) {
  const { show, more } = visibleCount(n);
  const slots = show + (more ? 1 : 0);
  const rw = slots * PITCH;
  const rx = clamp(stop.x, rw / 2 + 10, g.W - rw / 2 - 10);
  const y = stop.y - g.rowDy;
  const at = (k) => ({ x: rx - rw / 2 + PITCH / 2 + k * PITCH, y });
  return { show, more, at, pillX: clamp(stop.x, 80, g.W - 80), rx };
}

/** Which stop (0-3) a dragged token is over, or -1. Wider in x than y so a finger lands easily. */
export function nearestStop(px, py, g, reach = 100) {
  let best = -1;
  let bd = reach;
  g.stops.forEach((s, i) => {
    const x = clamp(s.x, 80, g.W - 80);
    const d = Math.hypot((px - x) * 0.7, py - s.y);
    if (d < bd) { bd = d; best = i; }
  });
  return best;
}

/** Ring color by fit: calm sage, slate, rose. */
export const fitColor = (f) => (f == null ? '#7d8aa0' : f >= 80 ? '#8fc7b5' : f >= 70 ? '#9db4d6' : '#c9a0a0');

export const monogram = (co = '') => {
  const w = co.split(/\s+/).filter((x) => /^[A-Za-z0-9]/.test(x));
  if (!w.length) return '?';
  return w.length > 1 ? w[0][0] + w[1][0] : w[0].slice(0, 2);
};
export const shortName = (co = '') => co.split(/\s+/)[0] || co;

/** The sky for an hour of the day. */
export function lightFor(date = new Date()) {
  const h = date.getHours();
  return h >= 5 && h < 9 ? 'dawn' : h >= 9 && h < 17 ? 'day' : h >= 17 && h < 20 ? 'dusk' : 'night';
}
export const LIGHTS = ['dawn', 'day', 'dusk', 'night'];
export const LIGHT_NAME = { dawn: 'Dawn', day: 'Day', dusk: 'Dusk', night: 'Night' };
