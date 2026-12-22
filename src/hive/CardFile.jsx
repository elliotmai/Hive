import { useEffect, useRef } from 'react';
import { moonAstro } from '../lib/sky.js';
import { KIND_COLOR, STRIP, cardTop, offsetAt, rubber } from './folksCards.js';

/*
 * Folks as a card file (the approved concept): each person is a dark index
 * card in a stack under a calm dusk sky. Drag the stack up and down like a
 * Rolodex (the card under your finger stays under it), tap the front card to
 * open the person, tap a card behind it to bring it forward. Every gesture has
 * a button: the Previous / Next buttons and the arrow keys here do the same as
 * the drag. Dates, gifts and notes stay in the person's sheet.
 *
 * `cards` is the whole stack, in order: { id, name, sub, tint, when, whenNote,
 * near, dates: [{ kind, text }], note, ideas, notes }. The canvas only draws;
 * Folks.jsx holds what is in front (`index`).
 */
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;

function rngf(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function noise(seed) {
  const r = rngf(seed), v = Array.from({ length: 256 }, r);
  return (x) => { const i = Math.floor(x), f = x - i, s = f * f * (3 - 2 * f); return lerp(v[i & 255], v[(i + 1) & 255], s); };
}
const n1 = noise(7);
const fb = (x) => n1(x) * 0.55 + n1(x * 2.1 + 11) * 0.3 + n1(x * 4.3 + 23) * 0.15;

function layer(w, h, D, paint) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * D)); c.height = Math.max(1, Math.round(h * D));
  const x = c.getContext('2d');
  x.scale(D, D);
  paint(x);
  return c;
}

/** Stars, a faint Milky Way, low clouds, three hills with trees: drawn once per size. */
function scenery(W, H, D) {
  const hy = H * 0.84;
  const stars = layer(W, H, D, (x) => {
    const r = rngf(42);
    for (let i = 0; i < 70; i += 1) {
      const t = i / 69, px = W * (-0.1 + t * 1.2), py = H * (0.62 - t * 0.5) + (r() - 0.5) * H * 0.06, rad = H * (0.08 + r() * 0.07);
      const gr = x.createRadialGradient(px, py, 0, px, py, rad);
      gr.addColorStop(0, 'rgba(170,185,215,.04)'); gr.addColorStop(1, 'rgba(170,185,215,0)');
      x.fillStyle = gr; x.fillRect(px - rad, py - rad, rad * 2, rad * 2);
    }
    for (let i = 0; i < 300; i += 1) {
      const t = r(), band = r() < 0.45;
      const px = band ? W * (-0.1 + t * 1.2) : r() * W;
      const py = band ? H * (0.62 - t * 0.5) + (r() - 0.5) * H * 0.16 : r() * hy * 0.9;
      x.fillStyle = `rgba(${215 + r() * 30 | 0},${225 + r() * 20 | 0},255,${0.25 + r() * 0.6})`;
      x.beginPath(); x.arc(px, py, 0.35 + r() ** 3 * 1.1, 0, TAU); x.fill();
    }
  });
  const clouds = layer(W, H, D, (x) => {
    const rc = rngf(9);
    for (let i = 0; i < 9; i += 1) {
      const bx = rc() * W, by = H * (0.52 + rc() * 0.28), len = W * (0.25 + rc() * 0.35);
      for (let j = 0; j < 26; j += 1) {
        const px = bx + (rc() - 0.5) * len, py = by + (rc() - 0.5) * H * 0.02, rad = H * (0.025 + rc() * 0.035);
        const gr = x.createRadialGradient(px, py, 0, px, py, rad);
        gr.addColorStop(0, 'rgba(150,165,195,.05)'); gr.addColorStop(1, 'rgba(150,165,195,0)');
        x.fillStyle = gr; x.fillRect(px - rad, py - rad, rad * 2, rad * 2);
      }
    }
  });
  const hills = layer(W, H, D, (x) => {
    const defs = [{ amp: 0.07, f: 2.2, s: 3, y: hy - H * 0.035, c: ['#1d2a45', '#121a30'] }, { amp: 0.08, f: 3.1, s: 41, y: hy - H * 0.005, c: ['#141d33', '#0c1222'] }, { amp: 0.07, f: 4.4, s: 77, y: hy + H * 0.03, c: ['#0b111f', '#070b15'] }];
    defs.forEach((L, li) => {
      const gr = x.createLinearGradient(0, L.y - H * L.amp, 0, H);
      gr.addColorStop(0, L.c[0]); gr.addColorStop(0.35, L.c[1]); gr.addColorStop(1, L.c[1]);
      x.fillStyle = gr; x.beginPath(); x.moveTo(0, H);
      const pts = [];
      for (let i = 0; i <= W; i += 3) { const y = L.y - fb((i / W) * L.f + L.s) * H * L.amp * 1.4 + H * L.amp * 0.4; pts.push([i, y]); x.lineTo(i, y); }
      x.lineTo(W, H); x.closePath(); x.fill();
      if (li === 2) {
        const rt = rngf(5);
        for (let k = 0; k < 26; k += 1) {
          const [px, py] = pts[Math.floor(rt() * pts.length)], th = H * (0.02 + rt() * 0.03), tw = th * 0.32;
          x.fillStyle = '#070b15'; x.beginPath(); x.moveTo(px, py - th); x.lineTo(px + tw, py + 2); x.lineTo(px - tw, py + 2); x.closePath(); x.fill();
        }
      }
    });
  });
  const moon = document.createElement('canvas');
  moon.width = 160; moon.height = 160;
  const m = moon.getContext('2d');
  const mg = m.createRadialGradient(70, 66, 6, 80, 80, 80);
  mg.addColorStop(0, '#e9e8e4'); mg.addColorStop(1, '#b7bbc4');
  m.fillStyle = mg; m.beginPath(); m.arc(80, 80, 80, 0, TAU); m.fill();
  m.save(); m.beginPath(); m.arc(80, 80, 80, 0, TAU); m.clip();
  const rm = rngf(11);
  for (let i = 0; i < 20; i += 1) {
    const px = 20 + rm() * 120, py = 20 + rm() * 120, rad = 8 + rm() * 20;
    const gr = m.createRadialGradient(px, py, 0, px, py, rad);
    gr.addColorStop(0, 'rgba(95,102,118,.30)'); gr.addColorStop(1, 'rgba(95,102,118,0)');
    m.fillStyle = gr; m.fillRect(px - rad, py - rad, rad * 2, rad * 2);
  }
  m.restore();
  const g2 = document.createElement('canvas');
  g2.width = 96; g2.height = 96;
  const gx = g2.getContext('2d'), id = gx.createImageData(96, 96), rg = rngf(3);
  for (let i = 0; i < 96 * 96; i += 1) { const v = rg() * 255 | 0; id.data[i * 4] = v; id.data[i * 4 + 1] = v; id.data[i * 4 + 2] = v; id.data[i * 4 + 3] = 255; }
  gx.putImageData(id, 0, 0);
  return { stars, clouds, hills, moon, grain: g2 };
}

function drawMoon(g, tex, x, y, r, p) {
  const k = Math.cos(p * TAU), waxing = p < 0.5;
  g.save(); g.translate(x, y);
  const gl = g.createRadialGradient(0, 0, r * 0.9, 0, 0, r * 3.2);
  gl.addColorStop(0, 'rgba(200,210,235,.10)'); gl.addColorStop(1, 'rgba(200,210,235,0)');
  g.fillStyle = gl; g.beginPath(); g.arc(0, 0, r * 3.2, 0, TAU); g.fill();
  g.save(); g.beginPath(); g.arc(0, 0, r, 0, TAU); g.clip(); g.globalAlpha = 0.16; g.drawImage(tex, -r, -r, r * 2, r * 2); g.restore();
  g.save();
  if (!waxing) g.scale(-1, 1);
  g.beginPath(); g.arc(0, 0, r, -Math.PI / 2, Math.PI / 2, false);
  g.ellipse(0, 0, Math.max(0.001, Math.abs(k)) * r, r, 0, Math.PI / 2, -Math.PI / 2, k > 0);
  g.closePath(); g.clip();
  if (!waxing) g.scale(-1, 1);
  g.drawImage(tex, -r, -r, r * 2, r * 2); g.restore();
  g.restore();
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function wrap(g, text, maxW, maxLines) {
  const words = String(text).split(/\s+/), lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (g.measureText(t).width <= maxW || !cur) cur = t; else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] = `${lines[maxLines - 1].replace(/\s*\S*$/, '')}…`; }
  return lines;
}
function fit(g, text, maxW, family, size, min) {
  let s = size;
  g.font = `400 ${s}px ${family}`;
  while (g.measureText(text).width > maxW && s > min) { s -= 1; g.font = `400 ${s}px ${family}`; }
}

export function CardFile({ cards, index, onIndex, onOpen, label }) {
  const host = useRef(null), canvas = useRef(null);
  const live = useRef({});
  live.current = { cards, index, onIndex, onOpen };
  const eng = useRef(null);

  useEffect(() => {
    const el = host.current, cv = canvas.current;
    const g = cv.getContext('2d');
    const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const css = getComputedStyle(el);
    const SANS = css.getPropertyValue('--font').trim() || 'system-ui, sans-serif';
    const SERIF = css.getPropertyValue('--font-display').trim() || 'Georgia, serif';
    const st = { W: 0, H: 0, D: 1, cw: 300, ch: 240, cy: 0, P: live.current.index, PT: live.current.index, drag: null, rects: [], dirty: true, scene: null, raf: 0 };
    eng.current = st;
    const now = new Date();
    const phase = moonAstro(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), 18) / 864e5 + 2440587.5).p;

    const fitSize = () => {
      const r = el.getBoundingClientRect();
      st.D = Math.min(window.devicePixelRatio || 1, 2); st.W = Math.round(r.width); st.H = Math.round(r.height);
      if (!st.W || !st.H) return;
      cv.width = Math.round(st.W * st.D); cv.height = Math.round(st.H * st.D);
      st.cw = clamp(st.W - 8, 240, 520); st.ch = clamp(st.H - STRIP * 3 - 24, 210, 300);
      st.cy = STRIP + st.ch / 2 + 10;
      st.scene = scenery(st.W, st.H, st.D);
      st.dirty = true;
    };
    const t0 = () => st.cy - st.ch / 2;

    function drawCard(c, i, d) {
      const { cw, ch } = st, ad = Math.abs(d);
      const s = 1 - 0.04 * Math.min(ad, 2.5), alpha = ad <= 1 ? 1 : clamp(1 - 0.45 * (ad - 1), 0, 1);
      if (alpha <= 0) return;
      const y = cardTop(d, t0(), ch), front = 1 - clamp(ad * 1.7, 0, 1), cx = st.W / 2;
      g.save(); g.globalAlpha = alpha; g.translate(cx, y); g.scale(s, s); g.translate(-cw / 2, 0);
      if (front > 0) {
        g.fillStyle = `rgba(32,42,66,${0.9 * front})`; roundRect(g, 6, ch - 2, cw - 12, 8, 4); g.fill();
        g.fillStyle = `rgba(26,34,56,${0.9 * front})`; roundRect(g, 12, ch + 3, cw - 24, 6, 3); g.fill();
      }
      const gr = g.createLinearGradient(0, 0, 0, ch);
      gr.addColorStop(0, '#1f2a46'); gr.addColorStop(1, '#141c32');
      g.fillStyle = gr; roundRect(g, 0, 0, cw, ch, 16); g.fill();
      g.save(); roundRect(g, 0, 0, cw, ch, 16); g.clip();
      g.globalAlpha = alpha * 0.045; g.fillStyle = g.createPattern(st.scene.grain, 'repeat'); g.fillRect(0, 0, cw, ch); g.globalAlpha = alpha;
      const sh = g.createLinearGradient(0, 0, cw, ch * 0.6);
      sh.addColorStop(0, 'rgba(255,255,255,.07)'); sh.addColorStop(0.6, 'rgba(255,255,255,0)');
      g.fillStyle = sh; g.fillRect(0, 0, cw, ch); g.restore();
      g.strokeStyle = 'rgba(255,255,255,.16)'; g.lineWidth = 1; roundRect(g, 0.5, 0.5, cw - 1, ch - 1, 16); g.stroke();
      const kind = c.dates[0]?.kind;
      g.fillStyle = kind ? KIND_COLOR[kind] || KIND_COLOR.other : '#8f9ab0'; roundRect(g, 0, 18, 3, 40, 2); g.fill();
      // header
      g.fillStyle = c.tint; g.beginPath(); g.arc(34, 30, 19, 0, TAU); g.fill();
      g.fillStyle = '#10151f'; g.font = `700 17px ${SANS}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(c.initials, 34, 31);
      g.textAlign = 'left'; g.fillStyle = '#fff'; fit(g, c.name, cw - 64 - 110, SERIF, 25, 15); g.fillText(c.name, 64, 24);
      g.fillStyle = '#a9b3c7'; g.font = `400 13px ${SANS}`; g.fillText(c.sub, 64, 46);
      g.textAlign = 'right';
      if (c.when) {
        g.fillStyle = '#eef2f8'; g.font = `600 14px ${SANS}`; g.fillText(c.whenDate, cw - 18, 24);
        g.fillStyle = c.near ? '#cfe6c9' : '#a9b3c7'; g.font = `400 12.5px ${SANS}`; g.fillText(c.when, cw - 18, 44);
      } else { g.fillStyle = '#a9b3c7'; g.font = `400 12.5px ${SANS}`; g.fillText('No dates yet', cw - 18, 34); }
      if (front > 0.02) {
        g.globalAlpha = alpha * front; g.textAlign = 'left';
        g.strokeStyle = 'rgba(255,255,255,.1)'; g.beginPath(); g.moveTo(18, STRIP + 14); g.lineTo(cw - 18, STRIP + 14); g.stroke();
        let y0 = STRIP + 38;
        g.font = `500 13px ${SANS}`;
        if (!c.dates.length) { g.fillStyle = '#a9b3c7'; g.fillText('Add a birthday from the Dates button.', 18, y0); }
        c.dates.forEach((o, k) => {
          g.fillStyle = KIND_COLOR[o.kind] || KIND_COLOR.other; g.beginPath(); g.arc(23, y0 - 4 + k * 22, 4, 0, TAU); g.fill();
          g.fillStyle = '#d3dbea'; g.fillText(o.text, 36, y0 + k * 22);
        });
        y0 += Math.max(1, c.dates.length) * 22 + 6;
        if (c.note) {
          g.fillStyle = 'rgba(238,242,248,.92)'; g.font = `italic 400 18px ${SERIF}`;
          const room = Math.max(0, Math.floor((ch - (y0 + 24) - 52) / 23));
          if (room > 0) wrap(g, `“${c.note}”`, cw - 36, Math.min(3, room)).forEach((ln, k) => g.fillText(ln, 18, y0 + 24 + k * 23));
        }
        g.fillStyle = '#a9b3c7'; g.font = `400 12.5px ${SANS}`;
        g.fillText(`${c.ideas} gift idea${c.ideas === 1 ? '' : 's'}, ${c.notes} note${c.notes === 1 ? '' : 's'}`, 18, ch - 28);
      }
      g.restore();
      st.rects.push({ id: c.id, i, x: cx - (cw * s) / 2, y, w: cw * s, h: (ad < 0.5 ? ch : STRIP) * s, front: ad < 0.5 });
    }

    function draw() {
      const { W, H, D } = st, sc = st.scene;
      if (!sc) return;
      g.setTransform(D, 0, 0, D, 0, 0); g.clearRect(0, 0, W, H);
      let gr = g.createLinearGradient(0, 0, 0, H * 0.88);
      gr.addColorStop(0, '#0d1428'); gr.addColorStop(1, '#4a4a6c');
      g.fillStyle = gr; g.fillRect(0, 0, W, H);
      g.drawImage(sc.stars, 0, 0, W, H); g.drawImage(sc.clouds, 0, 0, W, H);
      gr = g.createLinearGradient(0, H * 0.66, 0, H * 0.86);
      gr.addColorStop(0, 'rgba(74,74,108,0)'); gr.addColorStop(1, 'rgba(102,90,118,.45)');
      g.fillStyle = gr; g.fillRect(0, H * 0.66, W, H * 0.2);
      g.drawImage(sc.hills, 0, 0, W, H);
      const mr = clamp(Math.min(W, H) * 0.03, 12, 20);
      drawMoon(g, sc.moon, W - mr - 16, mr + 16, mr, phase);
      st.rects = [];
      const { cards: list } = live.current;
      const items = list.map((c, i) => ({ c, i, d: i - st.P })).filter((o) => Math.abs(o.d) < 3.4);
      const above = items.filter((o) => o.d < 0).sort((a, b) => a.d - b.d), below = items.filter((o) => o.d >= 0).sort((a, b) => a.d - b.d);
      g.save(); g.beginPath(); g.rect(0, 0, W, H); g.clip();
      above.forEach((o) => drawCard(o.c, o.i, o.d));
      below.forEach((o) => drawCard(o.c, o.i, o.d));
      g.restore();
    }

    let last = 0;
    function frame(ts) {
      const dt = Math.min(0.05, (ts - last) / 1000 || 0); last = ts;
      if (!st.drag) {
        const target = live.current.index, d = target - st.P;
        st.PT = target;
        if (Math.abs(d) > 0.002) { st.P = RM ? target : st.P + d * (1 - Math.exp(-dt * 10)); st.dirty = true; } else if (d !== 0) { st.P = target; st.dirty = true; }
      }
      if (st.dirty) { st.dirty = false; draw(); }
      st.raf = requestAnimationFrame(frame);
    }

    const pt = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const hit = (p) => { for (let k = st.rects.length - 1; k >= 0; k -= 1) { const r = st.rects[k]; if (p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) return r; } return null; };
    const onDown = (e) => {
      if (e.button > 0) return;
      cv.setPointerCapture(e.pointerId);
      const p = pt(e), h = hit(p), i0 = h ? h.i : Math.round(st.P);
      st.drag = { i0, f0: p.y - cardTop(i0 - st.P, t0(), st.ch), x: p.x, y: p.y, moved: false, v: 0, lp: st.P, lt: performance.now(), hit: h };
    };
    const onMove = (e) => {
      const d = st.drag; if (!d) return;
      const p = pt(e);
      if (!d.moved && Math.hypot(p.x - d.x, p.y - d.y) > 7) d.moved = true;
      if (!d.moved) return;
      st.P = rubber(d.i0 - offsetAt(p.y - d.f0, t0(), st.ch), live.current.cards.length - 1);
      const n = performance.now(), dtm = (n - d.lt) / 1000;
      if (dtm > 0.016) { d.v = lerp(d.v, (st.P - d.lp) / dtm, 0.5); d.lp = st.P; d.lt = n; }
      st.dirty = true;
    };
    const onUp = (e, cancel) => {
      const d = st.drag; if (!d) return;
      st.drag = null;
      const { cards: list, index: cur, onIndex: go, onOpen: open } = live.current, last2 = Math.max(0, list.length - 1);
      if (d.moved && !cancel) {
        const v = clamp(d.v, -9, 9), to = clamp(Math.round(st.P + (performance.now() - d.lt < 90 ? v * 0.2 : 0)), 0, last2);
        if (to !== cur) go(to); st.dirty = true;
      } else if (!d.moved && !cancel && d.hit) { if (d.hit.front) open(d.hit.id); else go(d.hit.i); } else { st.dirty = true; }
      void e;
    };
    const onKey = (e) => {
      const { cards: list, index: cur, onIndex: go, onOpen: open } = live.current, last2 = list.length - 1;
      const k = e.key; let h = true;
      if (k === 'ArrowDown') go(clamp(cur + 1, 0, last2)); else if (k === 'ArrowUp') go(clamp(cur - 1, 0, last2));
      else if (k === 'PageDown') go(clamp(cur + 3, 0, last2)); else if (k === 'PageUp') go(clamp(cur - 3, 0, last2));
      else if (k === 'Home') go(0); else if (k === 'End') go(Math.max(0, last2));
      else if (k === 'Enter' && list[cur]) open(list[cur].id); else h = false;
      if (h) e.preventDefault();
    };
    const onWheel = (e) => { e.preventDefault(); const { cards: list, index: cur, onIndex: go } = live.current; go(clamp(cur + (e.deltaY > 0 ? 1 : -1), 0, Math.max(0, list.length - 1))); };
    const up = (e) => onUp(e, false), cancel = (e) => onUp(e, true);
    cv.addEventListener('pointerdown', onDown); cv.addEventListener('pointermove', onMove); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', cancel);
    cv.addEventListener('keydown', onKey); cv.addEventListener('wheel', onWheel, { passive: false });
    const ro = new ResizeObserver(fitSize); ro.observe(el);
    fitSize();
    st.raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(st.raf); ro.disconnect();
      cv.removeEventListener('pointerdown', onDown); cv.removeEventListener('pointermove', onMove); cv.removeEventListener('pointerup', up); cv.removeEventListener('pointercancel', cancel);
      cv.removeEventListener('keydown', onKey); cv.removeEventListener('wheel', onWheel);
    };
  }, []);
  useEffect(() => { if (eng.current) eng.current.dirty = true; }, [cards, index]);

  const here = cards[index];
  return (
    <div className="fk-cardfile" ref={host}>
      <canvas ref={canvas} tabIndex={0} role="application"
        aria-label={`${label}. Up and down arrow keys move to the previous or next person. Enter opens the person.`} />
      <p className="hs-sr" aria-live="polite">{here ? `${here.name}, ${here.sub}. ${index + 1} of ${cards.length}` : ''}</p>
    </div>
  );
}
