/**
 * Hive TV's solar system, drawn to look like the real thing: a deep sky with
 * the Milky Way, a sun with a granulated, limb-darkened surface and a soft
 * corona, and planets with their own surfaces (banded giants, blue worlds
 * with continents and clouds, rusty deserts, cratered rock, ice giants),
 * spinning, lit from the sun with a soft terminator and a dark night side,
 * some with rings. Orbits are tilted, so planets pass in front of and behind
 * the sun and grow a little as they come nearer. Moons are small lit rocks,
 * with a faint halo in their status color (coral: waiting on you).
 *
 * Plain canvas 2D, no libraries. Every texture is drawn once to an offscreen
 * canvas, and each planet, moon, label and the sun's corona is composed into
 * its own small image, so a frame is almost all image draws: easy on a TV
 * stick. makeSolar(canvas, W, H) returns { draw(t, planets, fires, still), hit(x, y) }.
 */
import { lookOf } from './brainModel.js';
import { SPACE_COLOR } from './tvModel.js';

const TAU = Math.PI * 2;

function rng(seed) {
  let a = 2166136261;
  for (const c of String(seed)) a = Math.imul(a ^ c.charCodeAt(0), 16777619);
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const canvasOf = (w, h) => {
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  return [c, c.getContext('2d')];
};

const mix = (a, b, k) => a.map((v, i) => Math.round(v + (b[i] - v) * k));
const rgb = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

/* ----------------------------------------------------------------- sky --- */

function drawSky(W, H) {
  const [c, x] = canvasOf(W, H);
  const g = x.createRadialGradient(W * 0.5, H * 0.45, 0, W * 0.5, H * 0.45, Math.max(W, H) * 0.8);
  g.addColorStop(0, '#0d0f24'); g.addColorStop(0.6, '#07081a'); g.addColorStop(1, '#030309');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  const r = rng('sky');
  // The Milky Way: a diagonal band of dust and countless faint stars.
  x.save();
  x.translate(W / 2, H / 2); x.rotate(-0.42);
  for (let i = 0; i < 90; i++) {
    const px = (r() - 0.5) * W * 1.6, py = (r() - 0.5) * 130 * (0.6 + r());
    const rad = 40 + r() * 120;
    const tint = r() < 0.5 ? [120, 110, 170] : r() < 0.7 ? [170, 130, 110] : [110, 140, 190];
    const dg = x.createRadialGradient(px, py, 0, px, py, rad);
    dg.addColorStop(0, rgb(tint, 0.015 + r() * 0.015)); dg.addColorStop(1, rgb(tint, 0));
    x.fillStyle = dg; x.fillRect(px - rad, py - rad, rad * 2, rad * 2);
  }
  for (let i = 0; i < 2600; i++) {
    const px = (r() - 0.5) * W * 1.6, py = (r() + r() + r() - 1.5) * 90;
    x.fillStyle = `rgba(230,230,255,${0.03 + r() * 0.1})`; // faint: the band stays behind the planets
    x.fillRect(px, py, 0.8, 0.8);
  }
  // Dark dust lanes across the band.
  for (let i = 0; i < 26; i++) {
    const px = (r() - 0.5) * W * 1.5, py = (r() - 0.5) * 50, rad = 30 + r() * 70;
    const dg = x.createRadialGradient(px, py, 0, px, py, rad);
    dg.addColorStop(0, 'rgba(3,3,10,0.2)'); dg.addColorStop(1, 'rgba(3,3,10,0)');
    x.fillStyle = dg; x.fillRect(px - rad, py - rad, rad * 2, rad * 2);
  }
  x.restore();
  // Stars in their true colors: blue-white, white, yellow, orange, red.
  const COLORS = [[170, 195, 255], [215, 225, 255], [255, 255, 255], [255, 244, 225], [255, 214, 170], [255, 180, 140]];
  for (let i = 0; i < 520; i++) {
    const px = r() * W, py = r() * H, m = r();
    const size = m < 0.9 ? 0.6 + r() * 0.7 : 1.2 + r() * 1.1;
    const col = COLORS[Math.floor(r() * COLORS.length)];
    x.fillStyle = rgb(col, 0.35 + r() * 0.6);
    x.beginPath(); x.arc(px, py, size, 0, TAU); x.fill();
    if (m > 0.985) { // a few bright ones glow, with faint spikes
      const sg = x.createRadialGradient(px, py, 0, px, py, 10);
      sg.addColorStop(0, rgb(col, 0.5)); sg.addColorStop(1, rgb(col, 0));
      x.fillStyle = sg; x.fillRect(px - 10, py - 10, 20, 20);
      x.strokeStyle = rgb(col, 0.25); x.lineWidth = 0.6;
      x.beginPath(); x.moveTo(px - 9, py); x.lineTo(px + 9, py); x.moveTo(px, py - 9); x.lineTo(px, py + 9); x.stroke();
    }
  }
  return c;
}

/* ----------------------------------------------------------------- sun --- */

function drawSun(R) {
  const S = R * 2;
  const [c, x] = canvasOf(S, S);
  const r = rng('sun');
  x.save();
  x.beginPath(); x.arc(R, R, R, 0, TAU); x.clip();
  const g = x.createRadialGradient(R, R, 0, R, R, R);
  // Limb darkening: white-hot middle, deep orange edge.
  g.addColorStop(0, '#fffbea'); g.addColorStop(0.45, '#ffe7a8'); g.addColorStop(0.8, '#ffb35c'); g.addColorStop(1, '#e8662a');
  x.fillStyle = g; x.fillRect(0, 0, S, S);
  // Granulation: thousands of tiny convection cells.
  for (let i = 0; i < 2200; i++) {
    const a = r() * TAU, d = Math.sqrt(r()) * R;
    const px = R + Math.cos(a) * d, py = R + Math.sin(a) * d;
    const light = r() < 0.5;
    x.fillStyle = light ? `rgba(255,250,220,${0.06 + r() * 0.08})` : `rgba(190,80,20,${0.05 + r() * 0.08})`;
    x.beginPath(); x.arc(px, py, 0.8 + r() * 1.8, 0, TAU); x.fill();
  }
  // A couple of sunspots with their lighter penumbra.
  for (let i = 0; i < 3; i++) {
    const a = r() * TAU, d = (0.2 + r() * 0.5) * R;
    const px = R + Math.cos(a) * d, py = R + Math.sin(a) * d * 0.6, s = 2 + r() * 3.5;
    x.fillStyle = 'rgba(150,60,20,0.5)'; x.beginPath(); x.arc(px, py, s * 1.9, 0, TAU); x.fill();
    x.fillStyle = 'rgba(70,25,10,0.85)'; x.beginPath(); x.arc(px, py, s, 0, TAU); x.fill();
  }
  x.restore();
  return c;
}

/* ------------------------------------------------------------- planets --- */

const SIZE = { gas: 1.45, violet: 1.3, ice: 1.12, ocean: 1.1, terra: 1, desert: 0.86, rock: 0.72 };
const RINGED = new Set(['gas', 'violet', 'ice']);
const ATMOS = { terra: [120, 180, 255], ocean: [110, 150, 255], ice: [170, 230, 255], gas: [255, 220, 180], violet: [210, 170, 255], desert: [255, 170, 130], rock: null };

/**
 * A planet's surface as a strip twice as wide as it is tall, so it can
 * scroll past (the planet spins) and wrap around.
 */
function drawSurface(look, seed, R) {
  const H = R * 2, W = H * 2;
  const [c, x] = canvasOf(W, H);
  const r = rng(seed);
  const band = (cols, n, wobble) => {
    for (let y = 0; y < H; y++) {
      const v = y / H;
      const k = (Math.sin(v * n * Math.PI + Math.sin(v * 7) * wobble) + 1) / 2;
      const i = Math.floor(v * (cols.length - 1));
      const base = mix(cols[i], cols[Math.min(cols.length - 1, i + 1)], v * (cols.length - 1) - i);
      x.fillStyle = rgb(mix(base, cols[(i + 2) % cols.length], k * 0.35));
      x.fillRect(0, y, W, 1);
    }
    // Turbulent eddies along the band edges.
    for (let i = 0; i < 260; i++) {
      const px = r() * W, py = r() * H, w = 6 + r() * 26;
      x.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(60,30,10,0.07)';
      x.beginPath(); x.ellipse(px, py, w, 1 + r() * 2.5, 0, 0, TAU); x.fill();
    }
  };
  const craters = (n, dark, light) => {
    for (let i = 0; i < n; i++) {
      const px = r() * W, py = r() * H, s = 1 + r() * r() * R * 0.28;
      x.fillStyle = dark; x.beginPath(); x.arc(px, py, s, 0, TAU); x.fill();
      x.strokeStyle = light; x.lineWidth = Math.max(0.6, s * 0.18); x.beginPath(); x.arc(px - s * 0.12, py - s * 0.12, s, Math.PI * 0.9, Math.PI * 1.9); x.stroke();
    }
  };
  const blobs = (n, color, size) => {
    for (let i = 0; i < n; i++) {
      const cx = r() * W, cy = H * (0.15 + r() * 0.7);
      for (let k = 0; k < 9; k++) {
        x.fillStyle = color;
        x.beginPath(); x.arc(cx + (r() - 0.5) * size * 2.2, cy + (r() - 0.5) * size, size * (0.3 + r() * 0.6), 0, TAU); x.fill();
      }
    }
  };
  switch (look) {
    case 'gas': {
      band([[236, 214, 180], [196, 146, 98], [240, 222, 190], [170, 110, 70], [225, 190, 150], [150, 95, 60]], 11, 1.4);
      // A great storm.
      const sx = W * 0.3, sy = H * 0.62;
      x.fillStyle = 'rgba(190,80,50,0.75)'; x.beginPath(); x.ellipse(sx, sy, R * 0.32, R * 0.15, 0, 0, TAU); x.fill();
      x.fillStyle = 'rgba(230,140,100,0.6)'; x.beginPath(); x.ellipse(sx, sy, R * 0.18, R * 0.08, 0, 0, TAU); x.fill();
      break;
    }
    case 'violet':
      band([[205, 180, 240], [140, 100, 200], [220, 200, 250], [110, 80, 170], [180, 150, 225]], 9, 1.1);
      break;
    case 'ice':
      band([[205, 240, 245], [170, 225, 235], [190, 235, 242], [150, 210, 225]], 5, 0.5);
      break;
    case 'ocean': {
      band([[60, 100, 210], [40, 75, 180], [70, 115, 225], [35, 65, 160]], 6, 0.8);
      x.fillStyle = 'rgba(20,30,90,0.6)'; x.beginPath(); x.ellipse(W * 0.6, H * 0.4, R * 0.25, R * 0.13, 0, 0, TAU); x.fill();
      for (let i = 0; i < 40; i++) { x.fillStyle = 'rgba(240,245,255,0.35)'; x.beginPath(); x.ellipse(r() * W, r() * H, 6 + r() * 18, 1.2, 0, 0, TAU); x.fill(); }
      break;
    }
    case 'terra': {
      const g = x.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#2c64b8'); g.addColorStop(0.5, '#1d4f9c'); g.addColorStop(1, '#2a5fb0');
      x.fillStyle = g; x.fillRect(0, 0, W, H);
      blobs(7, 'rgb(74,122,64)', R * 0.38);
      blobs(4, 'rgb(150,130,85)', R * 0.2);
      // Ice caps.
      x.fillStyle = 'rgba(245,250,255,0.95)'; x.fillRect(0, 0, W, H * 0.07); x.fillRect(0, H * 0.93, W, H * 0.07);
      // Clouds.
      for (let i = 0; i < 120; i++) {
        x.fillStyle = `rgba(255,255,255,${0.25 + r() * 0.35})`;
        x.beginPath(); x.ellipse(r() * W, r() * H, 5 + r() * 22, 1.5 + r() * 4, (r() - 0.5) * 0.5, 0, TAU); x.fill();
      }
      break;
    }
    case 'desert': {
      // Mars-like: rust and umber, with dark plains and craters.
      const g = x.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#c9714a'); g.addColorStop(0.5, '#b65a36'); g.addColorStop(1, '#c46a44');
      x.fillStyle = g; x.fillRect(0, 0, W, H);
      blobs(6, 'rgba(110,50,35,0.55)', R * 0.3);
      craters(40, 'rgba(120,55,35,0.5)', 'rgba(230,160,120,0.35)');
      x.fillStyle = 'rgba(250,240,235,0.85)'; x.fillRect(0, 0, W, H * 0.05);
      break;
    }
    default: { // rock
      x.fillStyle = '#8f8a86'; x.fillRect(0, 0, W, H);
      blobs(8, 'rgba(70,66,64,0.45)', R * 0.28);
      craters(110, 'rgba(60,58,56,0.55)', 'rgba(210,205,200,0.4)');
    }
  }
  // Repeat the left edge on the right so the wrap is seamless.
  x.drawImage(c, 0, 0, W / 2, H, W / 2, 0, W / 2, H);
  return c;
}

function drawMoonTexture(R) {
  const S = R * 2;
  const [c, x] = canvasOf(S, S);
  const r = rng('moon');
  x.save(); x.beginPath(); x.arc(R, R, R, 0, TAU); x.clip();
  x.fillStyle = '#a8a4a0'; x.fillRect(0, 0, S, S);
  for (let i = 0; i < 40; i++) {
    const px = r() * S, py = r() * S, s = 0.6 + r() * r() * R * 0.4;
    x.fillStyle = 'rgba(70,68,66,0.45)'; x.beginPath(); x.arc(px, py, s, 0, TAU); x.fill();
  }
  x.restore();
  return c;
}

/** Light from the sun: a lit side, a soft terminator and a dark night side. */
function shade(x, px, py, rad, toSun, atmos) {
  const lx = Math.cos(toSun), ly = Math.sin(toSun);
  const g = x.createLinearGradient(px + lx * rad, py + ly * rad, px - lx * rad, py - ly * rad);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.42, 'rgba(0,0,0,0.05)');
  g.addColorStop(0.62, 'rgba(2,2,8,0.72)'); g.addColorStop(1, 'rgba(2,2,8,0.94)');
  x.fillStyle = g; x.beginPath(); x.arc(px, py, rad, 0, TAU); x.fill();
  // Limb darkening and a soft highlight toward the sun.
  const lg = x.createRadialGradient(px + lx * rad * 0.35, py + ly * rad * 0.35, rad * 0.1, px, py, rad);
  lg.addColorStop(0, 'rgba(255,255,255,0.10)'); lg.addColorStop(0.7, 'rgba(255,255,255,0)'); lg.addColorStop(1, 'rgba(0,0,0,0.35)');
  x.fillStyle = lg; x.beginPath(); x.arc(px, py, rad, 0, TAU); x.fill();
  if (atmos) { // a thin glowing atmosphere on the day side
    x.strokeStyle = rgb(atmos, 0.55); x.lineWidth = Math.max(1, rad * 0.08);
    x.beginPath(); x.arc(px, py, rad * 1.02, toSun - 1.3, toSun + 1.3); x.stroke();
  }
}

/** A ring system, back half or front half (the planet sits between them). */
function ring(x, px, py, rad, tilt, half, look, toSun) {
  const inner = rad * 1.35, outer = rad * 2.25;
  const cols = look === 'ice' ? ['rgba(190,225,235,', 'rgba(150,200,215,'] : look === 'violet' ? ['rgba(200,180,235,', 'rgba(150,120,200,'] : ['rgba(225,205,175,', 'rgba(170,140,105,'];
  x.save();
  x.translate(px, py); x.rotate(tilt);
  x.beginPath();
  if (half === 'back') x.rect(-outer - 2, -outer - 2, outer * 2 + 4, outer + 2);
  else x.rect(-outer - 2, 0, outer * 2 + 4, outer + 2);
  x.clip();
  x.scale(1, 0.26);
  for (let k = 0; k < 14; k++) {
    const rr = inner + (outer - inner) * (k / 13);
    const a = k === 9 ? 0.05 : 0.18 + 0.22 * Math.abs(Math.sin(k * 1.7));
    x.strokeStyle = `${cols[k % 2]}${a})`; x.lineWidth = (outer - inner) / 14 + 0.6;
    x.beginPath(); x.arc(0, 0, rr, 0, TAU); x.stroke();
  }
  x.restore();
  // The planet's shadow falls on the ring behind it, away from the sun.
  if (half === 'front') return;
  x.save();
  x.translate(px, py);
  x.rotate(tilt); x.scale(1, 0.26); // only on the ring itself
  x.beginPath(); x.arc(0, 0, outer, 0, TAU); x.arc(0, 0, inner, 0, TAU, true); x.clip('evenodd');
  x.scale(1, 1 / 0.26); x.rotate(toSun + Math.PI - tilt);
  x.fillStyle = 'rgba(2,2,8,0.55)';
  x.fillRect(0, -rad * 0.9, outer, rad * 1.8 * 0.35);
  x.restore();
}

/** The sun's corona and faint streamers, drawn once; the frame only turns it. */
function drawCorona(SUN_R, dpr) {
  const r = SUN_R * 4.6 * 1.03;
  const half = Math.ceil(r * dpr);
  const [c, x] = canvasOf(half * 2, half * 2);
  x.setTransform(dpr, 0, 0, dpr, half, half);
  for (const [rad, a, col] of [[SUN_R * 4.6, 0.1, '255,170,90'], [SUN_R * 2.4, 0.22, '255,200,120'], [SUN_R * 1.4, 0.42, '255,235,190']]) {
    const g = x.createRadialGradient(0, 0, SUN_R * 0.9, 0, 0, rad);
    g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(1, `rgba(${col},0)`);
    x.fillStyle = g; x.beginPath(); x.arc(0, 0, rad, 0, TAU); x.fill();
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU, len = SUN_R * (1.9 + 0.5 * Math.sin(i * 2.3));
    const g = x.createLinearGradient(Math.cos(a) * SUN_R, Math.sin(a) * SUN_R, Math.cos(a) * len, Math.sin(a) * len);
    g.addColorStop(0, 'rgba(255,220,170,0.1)'); g.addColorStop(1, 'rgba(255,220,170,0)');
    x.strokeStyle = g; x.lineWidth = 10;
    x.beginPath(); x.moveTo(Math.cos(a) * SUN_R, Math.sin(a) * SUN_R); x.lineTo(Math.cos(a) * len, Math.sin(a) * len); x.stroke();
  }
  return { c, r: half / dpr };
}

/* --------------------------------------------------------------- solar --- */

export function makeSolar(canvas, W, H, dpr = 1) {
  const x = canvas.getContext('2d');
  const SUN_R = 62;
  const cx = W / 2, cy = H / 2 - 40;
  const TEX_R = Math.round(48 * dpr);
  const sky = drawSky(W, H);
  const sunTex = drawSun(Math.round(SUN_R * dpr));
  const corona = drawCorona(SUN_R, dpr);
  const moonTex = drawMoonTexture(Math.round(10 * dpr));
  const surfaces = new Map(); // key → strip
  const sprites = new Map(); // key → the planet as last composed (surface, tint, light, rings)
  const moons = new Map(); // color + light angle → a lit moon with its halo
  const labels = new Map(); // name + dim → the label, drawn once
  let back = null, backKey = ''; // the sky with the orbits on it
  let last = []; // the bodies as last drawn, for hit()

  const surfaceOf = (p) => {
    if (!surfaces.has(p.key)) surfaces.set(p.key, drawSurface(p.look, p.key, TEX_R));
    return surfaces.get(p.key);
  };

  /*
   * Every gradient, clip and ring is costly on a TV stick, so each body is
   * composed into its own small image and a frame is mostly drawImage. A
   * planet is composed again only every REDRAW_MS (it spins and the light
   * moves slowly), and never all at once, so no single frame does them all.
   */
  const REDRAW_MS = 500, IDLE_MS = 2000;
  function spriteOf(p, t) {
    let s = sprites.get(p.key);
    const half = Math.ceil(p.full * (p.ringed ? 2.3 : 1.15) * dpr) + 3; // room for it at its nearest
    const every = (p.dim ? IDLE_MS : REDRAW_MS) + (p.seed % 9) * 40; // a dimmed, idle planet is recomposed less often
    if (s && s.half === half && t - s.t < every && Math.abs(s.toSun - p.toSun) < (p.dim ? 0.15 : 0.06)) return s;
    if (!s || s.half !== half) {
      const [c, k] = canvasOf(half * 2, half * 2);
      s = { c, x: k, half };
      sprites.set(p.key, s);
    }
    s.t = t; s.toSun = p.toSun; s.rad = p.rad;
    const k = s.x, h = s.half;
    k.setTransform(1, 0, 0, 1, 0, 0);
    k.clearRect(0, 0, h * 2, h * 2);
    k.setTransform(dpr, 0, 0, dpr, h, h);
    const { rad, toSun } = p;
    const tilt = 0.18 + (p.seed % 7) * 0.04;
    if (p.ringed) ring(k, 0, 0, rad, tilt, 'back', p.look, toSun);
    const strip = surfaceOf(p);
    const sh = strip.height, sw = strip.width;
    const off = ((t * p.spin) % (sw / 2) + sw / 2) % (sw / 2);
    k.save();
    k.beginPath(); k.arc(0, 0, rad, 0, TAU); k.clip();
    k.drawImage(strip, off, 0, sh, sh, -rad, -rad, rad * 2, rad * 2);
    if (p.tint) { // the project's own color, washed over its surface
      k.globalCompositeOperation = 'soft-light'; k.globalAlpha = 0.55;
      k.fillStyle = p.tint; k.fillRect(-rad, -rad, rad * 2, rad * 2);
      k.globalCompositeOperation = 'source-over'; k.globalAlpha = 1;
    }
    k.restore();
    shade(k, 0, 0, rad, toSun, ATMOS[p.look]);
    if (p.ringed) ring(k, 0, 0, rad, tilt, 'front', p.look, toSun);
    return s;
  }

  function drawSunNow(t) {
    const pulse = 1 + 0.03 * Math.sin(t / 2300);
    // Corona and streamers, drawn once (drawCorona); it breathes. It does not
    // turn: a rotated image this big costs a TV stick a third of its frame.
    const cr = corona.r * pulse;
    x.drawImage(corona.c, cx - cr, cy - cr, cr * 2, cr * 2);
    x.save();
    x.translate(cx, cy);
    x.rotate(t / 90000); // the surface turns slowly
    x.drawImage(sunTex, -SUN_R, -SUN_R, SUN_R * 2, SUN_R * 2);
    x.restore();
  }

  function drawPlanet(p, t) {
    const s = spriteOf(p, t);
    const k = p.rad / s.rad; // it grows a little as it comes nearer, between redraws
    const h = (s.half / dpr) * k;
    x.drawImage(s.c, p.px - h, p.py - h, h * 2, h * 2);
  }

  function drawMoon(m) {
    const { mx, my, mr, toSun, color } = m;
    const q = Math.round(((toSun % TAU) + TAU) % TAU / TAU * 32) % 32; // the light, in 32 steps
    const id = `${color || ''}|${q}`;
    let spr = moons.get(id);
    if (!spr) {
      const R0 = 4.4, half = Math.ceil(R0 * 2.7 * dpr) + 2;
      const [c, k] = canvasOf(half * 2, half * 2);
      k.setTransform(dpr, 0, 0, dpr, half, half);
      if (color) { // its status, as a faint halo
        const g = k.createRadialGradient(0, 0, R0, 0, 0, R0 * 2.6);
        g.addColorStop(0, color.replace('rgb', 'rgba').replace(')', ',0.55)')); g.addColorStop(1, color.replace('rgb', 'rgba').replace(')', ',0)'));
        k.fillStyle = g; k.beginPath(); k.arc(0, 0, R0 * 2.6, 0, TAU); k.fill();
      }
      k.drawImage(moonTex, -R0, -R0, R0 * 2, R0 * 2);
      shade(k, 0, 0, R0, (q / 32) * TAU, null);
      spr = { c, half, R0 };
      moons.set(id, spr);
    }
    const h = (spr.half / dpr) * (mr / spr.R0);
    x.drawImage(spr.c, mx - h, my - h, h * 2, h * 2);
  }

  function labelOf(name, dim) {
    const id = `${dim ? 1 : 0}|${name}`;
    let l = labels.get(id);
    if (!l) {
      const font = dim ? '500 17px "Atkinson Hyperlegible Next", sans-serif' : '600 24px "Atkinson Hyperlegible Next", sans-serif';
      x.font = font;
      const w = Math.ceil(x.measureText(name).width) + 12, hgt = dim ? 30 : 40;
      const [c, k] = canvasOf(Math.ceil(w * dpr), Math.ceil(hgt * dpr));
      k.setTransform(dpr, 0, 0, dpr, 0, 0);
      k.font = font; k.textAlign = 'center'; k.textBaseline = 'alphabetic';
      const base = dim ? 21 : 28;
      k.lineWidth = 5; k.strokeStyle = `rgba(3,3,10,${dim ? 0.5 : 0.85})`; k.strokeText(name, w / 2, base);
      k.fillStyle = `rgba(237,234,255,${dim ? 0.38 : 0.92})`; k.fillText(name, w / 2, base);
      l = { c, w, h: hgt, base };
      if (labels.size > 200) labels.clear();
      labels.set(id, l);
    }
    return l;
  }

  /** The sky with every orbit drawn on it, composed again only when the planets change. */
  function backdrop(planets) {
    const seen = new Map(); // rx → the orbit, dim only if every planet on it is
    for (const p of planets) seen.set(p.rx, { rx: p.rx, ry: p.ry, dim: (seen.get(p.rx)?.dim ?? true) && p.dim });
    const orbits = [...seen.values()];
    const id = orbits.map((o) => `${o.rx.toFixed(1)}${o.dim ? 'd' : ''}`).join(',');
    if (back && id === backKey) return back;
    if (!back) back = canvasOf(Math.round(W * dpr), Math.round(H * dpr));
    const [c, k] = back;
    k.setTransform(dpr, 0, 0, dpr, 0, 0);
    k.drawImage(sky, 0, 0, W, H);
    for (const o of orbits) { // faint, brighter on the near side
      k.lineWidth = 1.2;
      k.strokeStyle = `rgba(170,180,255,${o.dim ? 0.035 : 0.07})`;
      k.beginPath(); k.ellipse(cx, cy, o.rx, o.ry, 0, Math.PI, TAU); k.stroke();
      k.strokeStyle = `rgba(170,180,255,${o.dim ? 0.06 : 0.13})`;
      k.beginPath(); k.ellipse(cx, cy, o.rx, o.ry, 0, 0, Math.PI); k.stroke();
    }
    backKey = id;
    return [c, k];
  }

  /**
   * One frame. `list` is planets() from tvModel ({ id, key, name, active,
   * moons: [{ id, color }] }); `fires` the planets that just reported
   * ({ id, t0 }). Returns nothing; draws everything.
   */
  function draw(t, list, fires = [], still = false) {
    const time = still ? 0 : t;
    x.setTransform(1, 0, 0, 1, 0, 0);

    const n = list.length || 1;
    const maxRx = W / 2 - 70;
    const TILT = 0.64; // how far we look down on the plane
    const bodies = [];
    // A few shared orbits rather than one per planet, so planets never pile up:
    // planets on one orbit are spaced evenly round it, and
    // each orbit takes a share in proportion to its length. Name order, so a
    // planet keeps its place as activity reshuffles the list.
    const sorted = [...list].sort((p, q) => String(p.key || p.id).localeCompare(String(q.key || q.id)));
    const K = Math.min(4, Math.max(1, Math.ceil(n / 8)));
    const radii = K === 1 ? [150 + (maxRx - 150) * 0.55] : Array.from({ length: K }, (_, k) => 165 + (maxRx - 165) * k / (K - 1));
    const total = radii.reduce((a, r) => a + r, 0);
    const counts = radii.map((r) => Math.floor(n * r / total));
    for (let k = K - 1, left = n - counts.reduce((a, c) => a + c, 0); left > 0; k = (k - 1 + K) % K, left--) counts[k]++; // spares go outermost first
    const slot = []; // planet index → [orbit, place on it, planets on it]
    counts.forEach((c, k) => { for (let j = 0; j < c; j++) slot.push([k, j, c]); });
    const crowd = n > 14 ? Math.sqrt(14 / n) : 1; // a full sky draws them a little smaller
    sorted.forEach((pl, i) => {
      const fallback = lookOf(pl.key || pl.id);
      const style = pl.style || { look: fallback, size: SIZE[fallback] || 1, rings: RINGED.has(fallback), color: null };
      const look = style.look;
      const [k, j, c] = slot[i];
      const rx = radii[k];
      const ry = rx * TILT;
      const seed = [...String(pl.key || pl.id)].reduce((a, ch) => a + ch.charCodeAt(0), 0);
      // Every orbit turns at the same pace, so the whole system wheels round
      // as one and planets on neighboring orbits never drift into each other;
      // each orbit is set half a place round from the one inside it.
      const a = time * 0.000012 + ((j + (k % 2) * 0.5) / c) * TAU;
      const depth = Math.sin(a); // -1 far side, +1 near side
      const px = cx + Math.cos(a) * rx, py = cy + Math.sin(a) * ry;
      const scale = 0.82 + 0.22 * (depth + 1) / 2;
      const rad = 21 * style.size * scale * crowd; // its fixed size: activity shows in moons and firings, not by resizing
      const toSun = Math.atan2(cy - py, cx - px);
      const body = {
        kind: 'planet', id: pl.id, key: pl.key || pl.id, name: pl.name, look, seed, px, py, rad, full: 21 * style.size * 1.04 * crowd, toSun, depth,
        spin: 0.004 + (seed % 5) * 0.0012, ringed: style.rings, tint: style.color ? hexToRgb(style.color) : null, rx, ry,
        dim: Boolean(pl.dim),
      };
      bodies.push(body);
      (pl.moons || []).forEach((m, j) => {
        const md = rad * (body.ringed ? 2.6 : 1.9) + j * 9;
        const b = time * (0.0009 / (1 + j * 0.4)) + j * 2.1 + seed;
        const mx = px + Math.cos(b) * md, my = py + Math.sin(b) * md * 0.45;
        bodies.push({ kind: 'moon', id: m.id, mx, my, mr: 4.2 * scale, toSun: Math.atan2(cy - my, cx - mx), color: hexToRgb(SPACE_COLOR[m.tone] || '#8a86ad'), depth: depth + Math.sin(b) * 0.05 });
      });
    });

    x.drawImage(backdrop(bodies.filter((b) => b.kind === 'planet'))[0], 0, 0);
    x.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Far side first, then the sun, then the near side.
    bodies.sort((a, b) => a.depth - b.depth);
    let sunDrawn = false;
    for (const b of bodies) {
      if (!sunDrawn && b.depth >= 0) { drawSunNow(t); sunDrawn = true; }
      if (b.kind === 'planet') {
        // A project with nothing working right now is shown dimmed.
        if (b.dim) x.globalAlpha = 0.32;
        drawPlanet(b, time);
        x.globalAlpha = 1;
      } else drawMoon(b);
    }
    if (!sunDrawn) drawSunNow(t);

    // Labels, always on top.
    for (const b of bodies) {
      if (b.kind !== 'planet' || !b.name) continue;
      const l = labelOf(b.name, b.dim);
      const ly = b.py + b.rad * (b.ringed ? 1.1 : 1) + (b.dim ? 20 : 30);
      const lx = Math.min(W - l.w / 2, Math.max(l.w / 2, b.px)); // kept on screen at the edges
      x.drawImage(l.c, lx - l.w / 2, ly - l.base, l.w, l.h);
    }
    last = bodies;

    // Firings (tvModel fireFor): light from one body to another, a comet on
    // a gentle curve; a moon to its planet in its own color, anything into
    // the sun warm white, something learned peach, one project to another
    // violet. A subagent's firing is a ring pulsing out from its moon.
    const where = new Map([['sun', { x: cx, y: cy, r: SUN_R }]]);
    for (const b of bodies) {
      if (b.kind === 'planet') where.set(b.id, { x: b.px, y: b.py, r: b.rad });
      else where.set(b.id, { x: b.mx, y: b.my, r: b.mr });
    }
    for (const f of fires) {
      const k = (t - f.t0) / 1500;
      if (k < 0 || k > 1) continue;
      const A = where.get(f.from), B = where.get(f.to);
      if (!A || !B) continue;
      const col = f.kind === 'agent' ? '160,255,220' : f.kind === 'link' ? '200,160,255' : f.kind === 'brain' ? '255,190,150' : f.to === 'sun' ? '255,240,220' : '170,200,255';
      if (A === B) { // a pulse on the spot
        for (const d of [0, 0.25]) {
          const kk = Math.max(0, k - d);
          x.strokeStyle = `rgba(${col},${0.8 * (1 - kk)})`; x.lineWidth = 2.5;
          x.beginPath(); x.arc(A.x, A.y, A.r + 4 + kk * 26, 0, TAU); x.stroke();
        }
        continue;
      }
      const bend = f.to === 'sun' ? 0.18 : 0.3;
      const mxp = (A.x + B.x) / 2 - (B.y - A.y) * bend, myp = (A.y + B.y) / 2 + (B.x - A.x) * bend;
      const point = (u) => {
        const v = 1 - u;
        return [v * v * A.x + 2 * v * u * mxp + u * u * B.x, v * v * A.y + 2 * v * u * myp + u * u * B.y];
      };
      const size = f.to === 'sun' || f.kind === 'link' ? 4.5 : 3;
      const head = Math.min(1, k * 1.25);
      for (let s = 0; s < 14; s++) {
        const u = head - s * 0.024;
        if (u <= 0) break;
        const [qx, qy] = point(u);
        const a = (1 - s / 14) * (1 - k * 0.6);
        x.fillStyle = `rgba(${col},${0.8 * a})`;
        x.beginPath(); x.arc(qx, qy, size * (1 - s / 16), 0, TAU); x.fill();
      }
      const [hx, hy] = point(head);
      const hg = x.createRadialGradient(hx, hy, 0, hx, hy, size * 5);
      hg.addColorStop(0, `rgba(${col},${0.7 * (1 - k)})`); hg.addColorStop(1, `rgba(${col},0)`);
      x.fillStyle = hg; x.beginPath(); x.arc(hx, hy, size * 5, 0, TAU); x.fill();
      // A flare where it leaves, and where it lands once it gets there.
      const flare = (P, amt) => {
        if (amt <= 0) return;
        const fg = x.createRadialGradient(P.x, P.y, P.r, P.x, P.y, P.r * 2.2 + 6);
        fg.addColorStop(0, `rgba(${col},${0.45 * amt})`); fg.addColorStop(1, `rgba(${col},0)`);
        x.fillStyle = fg; x.beginPath(); x.arc(P.x, P.y, P.r * 2.2 + 6, 0, TAU); x.fill();
      };
      flare(A, 1 - k * 1.6);
      if (B !== where.get('sun')) flare(B, head >= 1 ? 1 - (k - 0.8) / 0.2 : 0);
    }
  }

  /** What is under a point (CSS pixels): the nearest moon or planet there, as { kind, id }, or null. */
  function hit(px, py) {
    let best = null;
    for (const b of last) {
      const bx = b.kind === 'planet' ? b.px : b.mx, by = b.kind === 'planet' ? b.py : b.my;
      const r = (b.kind === 'planet' ? b.rad : b.mr) + (b.kind === 'planet' ? 8 : 10);
      const d = Math.hypot(px - bx, py - by);
      if (d <= r && (!best || (b.kind === 'moon' && best.kind === 'planet') || d < best.d)) best = { kind: b.kind, id: b.id, d };
    }
    return best && { kind: best.kind, id: best.id };
  }

  return { draw, hit };
}

function hexToRgb(h) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(h));
  if (!m) return null;
  const v = parseInt(m[1], 16);
  return `rgb(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255})`;
}
