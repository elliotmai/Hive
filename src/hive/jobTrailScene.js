// The Job Search landscape, drawn once per size and light onto a canvas: layered ridges in haze, a slope with
// trees, and the trail on it. Calm and realistic: no bright colors, no shadows under things.
import { LIGHTS } from './jobTrailModel.js';

const SKY = {
  dawn: { top: '#4a6384', mid: '#8c9db5', hor: '#e2c3b4', haze: '#cdb6ae', tone: 0.9, glow: 'rgba(255,208,184,.55)', gy: 0.3, gx: 0.7, cloud: 0.16 },
  day: { top: '#6c98c0', mid: '#a8c4d9', hor: '#e4edef', haze: '#c8d7dd', tone: 1, glow: 'rgba(255,248,236,.42)', gy: 0.2, gx: 0.74, cloud: 0.28 },
  dusk: { top: '#2d3a5c', mid: '#76708f', hor: '#cf9a94', haze: '#a68b95', tone: 0.7, glow: 'rgba(238,170,152,.5)', gy: 0.31, gx: 0.28, cloud: 0.14 },
  night: { top: '#09111f', mid: '#15203a', hor: '#2b3956', haze: '#27334f', tone: 0.36, glow: 'rgba(150,170,210,.25)', gy: 0.13, gx: 0.76, cloud: 0.05, stars: true },
};

function rng(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => { const x = rgb(a); const y = rgb(b); return x.map((v, i) => Math.round(v + (y[i] - v) * t)); };
/** A base color pushed toward the haze, then darkened by the light's tone. */
const tone = (hex, haze, hz, k) => `rgb(${mix(hex, haze, hz).map((v) => Math.round(v * k + 8 * (1 - k))).join(',')})`;

function ridge(seed, base, amp, W, H, peaky) {
  const r = rng(seed);
  const ph = [0, 1, 2, 3].map(() => r() * 6.28);
  const fr = [1.3, 2.9, 6.3, 13.1];
  const am = [1, 0.55, 0.28, 0.13];
  return (x) => {
    let s = 0;
    for (let k = 0; k < 4; k++) {
      let v = Math.sin((x / W) * 3.1416 * fr[k] + ph[k]);
      if (peaky && k < 2) v = 1 - 2 * Math.abs(v);
      s += am[k] * v;
    }
    return base * H - (amp * H * s) / 1.96;
  };
}

export function drawTrailScene(canvas, g, light) {
  const { W, H } = g;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  const cx = canvas.getContext('2d');
  cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const p = SKY[LIGHTS.includes(light) ? light : 'day'];
  const tn = p.tone;
  const R = rng(7);

  let gr = cx.createLinearGradient(0, 0, 0, H * 0.38);
  gr.addColorStop(0, p.top); gr.addColorStop(0.55, p.mid); gr.addColorStop(1, p.hor);
  cx.fillStyle = gr; cx.fillRect(0, 0, W, H);
  if (p.stars) for (let i = 0; i < 140; i++) { cx.fillStyle = `rgba(235,240,255,${0.25 + R() * 0.6})`; const s = 0.5 + R() * 1.1; cx.fillRect(R() * W, R() * H * 0.3, s, s); }
  gr = cx.createRadialGradient(W * p.gx, H * p.gy, 0, W * p.gx, H * p.gy, Math.max(W, H) * 0.5);
  gr.addColorStop(0, p.glow); gr.addColorStop(1, 'rgba(0,0,0,0)');
  cx.fillStyle = gr; cx.fillRect(0, 0, W, H * 0.5);
  if (p.stars) { cx.fillStyle = 'rgba(232,238,250,.9)'; cx.beginPath(); cx.arc(W * p.gx, H * p.gy, Math.max(9, W * 0.018), 0, 6.29); cx.fill(); }
  for (let i = 0; i < 5; i++) {
    cx.save(); cx.translate(W * (0.1 + R() * 0.8), H * (0.07 + R() * 0.15)); cx.scale(1, 0.16);
    const rr = 110 + R() * 160;
    gr = cx.createRadialGradient(0, 0, 0, 0, 0, rr); gr.addColorStop(0, `rgba(255,255,255,${p.cloud})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
    cx.fillStyle = gr; cx.beginPath(); cx.arc(0, 0, rr, 0, 6.29); cx.fill(); cx.restore();
  }

  const trailEnd = g.P(1).x;
  const layers = [
    { c: '#7d94a8', b: 0.255, a: 0.05, s: 3, hz: 0.62, peaky: true, tr: 0 },
    { c: '#6b8598', b: 0.285, a: 0.045, s: 5, hz: 0.5, peaky: true, tr: 0.9 },
    { c: '#587672', b: 0.31, a: 0.04, s: 7, hz: 0.36, tr: 1.3 },
    { c: '#46645b', b: 0.325, a: 0.03, s: 11, hz: 0.22, tr: 2 },
  ];
  layers.forEach((l, i) => {
    const f = ridge(l.s * 13, l.b, l.a, W, H, l.peaky);
    const y = (x) => f(x) - (i === 1 ? 0.075 * H * Math.exp(-(((x - trailEnd) / (0.17 * W)) ** 2)) : 0) - (i === 0 ? 0.02 * H * Math.exp(-(((x - W * 0.3) / (0.12 * W)) ** 2)) : 0);
    const col = tone(l.c, p.haze, l.hz, tn);
    cx.beginPath(); cx.moveTo(0, H);
    for (let x = 0; x <= W + 4; x += 4) cx.lineTo(x, y(x));
    cx.lineTo(W, H); cx.closePath();
    gr = cx.createLinearGradient(0, H * 0.2, 0, H * 0.5);
    gr.addColorStop(0, col); gr.addColorStop(1, tone(l.c, p.haze, Math.min(0.9, l.hz + 0.28), tn));
    cx.fillStyle = gr; cx.fill();
    cx.save(); cx.clip();
    const lit = cx.createLinearGradient(W * p.gx - W * 0.5, 0, W * p.gx + W * 0.5, 0);
    lit.addColorStop(0, 'rgba(255,240,225,0)'); lit.addColorStop(0.5, `rgba(255,240,225,${0.1 * tn})`); lit.addColorStop(1, 'rgba(255,240,225,0)');
    cx.fillStyle = lit; cx.fillRect(0, 0, W, H);
    const m = cx.createLinearGradient(0, H * 0.24, 0, H * 0.42);
    m.addColorStop(0, 'rgba(0,0,0,0)'); m.addColorStop(1, p.haze);
    cx.globalAlpha = 0.32; cx.fillStyle = m; cx.fillRect(0, H * 0.24, W, H * 0.2); cx.globalAlpha = 1; cx.restore();
    if (l.tr) { cx.fillStyle = col; for (let x = 0; x < W; x += 2) { const hh = (1 + R() * 3.5) * l.tr; cx.fillRect(x, y(x) - hh, 1.4, hh + 1); } }
  });

  const fy = ridge(91, 0.335, 0.022, W, H);
  cx.beginPath(); cx.moveTo(0, H);
  for (let x = 0; x <= W + 4; x += 4) cx.lineTo(x, fy(x));
  cx.lineTo(W, H); cx.closePath();
  gr = cx.createLinearGradient(0, H * 0.3, 0, H);
  gr.addColorStop(0, tone('#5c7e64', p.haze, 0.2, tn)); gr.addColorStop(0.35, tone('#47674b', p.haze, 0.05, tn)); gr.addColorStop(1, tone('#1f3328', p.haze, 0, tn));
  cx.fillStyle = gr; cx.fill();
  cx.save(); cx.clip();
  for (let i = 0; i < 420; i++) {
    const x = R() * W; const y = H * 0.34 + R() * H * 0.66;
    cx.strokeStyle = `rgba(${R() < 0.5 ? '150,185,140' : '20,40,30'},${0.05 + R() * 0.07})`; cx.lineWidth = 1;
    cx.beginPath(); cx.moveTo(x, y); cx.lineTo(x + (R() - 0.5) * 3, y - 3 - R() * 7 * (y / H)); cx.stroke();
  }
  cx.restore();

  // The trail.
  const N = 70;
  const pts = [];
  for (let i = 0; i <= N; i++) { const t = i / N; const q = g.P(t); pts.push({ x: q.x, y: q.y, w: g.w(t), t }); }
  const stone = tone('#b0ad9f', p.haze, 0.04, tn);
  const edge = tone('#738069', p.haze, 0.04, tn);
  const worn = tone('#c6c3b5', p.haze, 0.04, tn);
  cx.lineCap = 'round';
  const seg = (col, k, add) => {
    for (let i = 0; i < N; i++) {
      const a = pts[i]; const b = pts[i + 1];
      cx.strokeStyle = col; cx.globalAlpha = Math.min(1, 1.15 - 0.45 * b.t); cx.lineWidth = (a.w + b.w) * k + add;
      cx.beginPath(); cx.moveTo(a.x, a.y); cx.lineTo(b.x, b.y); cx.stroke();
    }
    cx.globalAlpha = 1;
  };
  seg(edge, 1, 7); seg(stone, 1, 0); seg(worn, 0.45, 0);
  for (let i = 0; i < 260; i++) {
    const t = Math.pow(R(), 1.2); const q = g.P(t); const w = g.w(t);
    cx.fillStyle = `rgba(${R() < 0.5 ? '70,70,62' : '210,206,190'},${0.12 + R() * 0.2})`;
    const s = (0.6 + R() * 1.6) * g.sc * (1 - t * 0.6);
    cx.fillRect(q.x + (R() - 0.5) * w * 1.7, q.y + (R() - 0.5) * 3, s * 1.6, s);
  }

  // Trees on the slope, never on the trail.
  const near = (y) => { let best = pts[0]; let d = 1e9; for (const q of pts) { const dd = Math.abs(q.y - y); if (dd < d) { d = dd; best = q; } } return best; };
  const trees = [];
  for (let i = 0; i < 190; i++) {
    const x = R() * W; const y = fy(x) + 10 + Math.pow(R(), 0.8) * (H * 0.98 - fy(x) - 10);
    const q = near(y);
    if (y >= g.ht - 6 && y <= g.hb + 20 && Math.abs(x - q.x) < q.w + 22) continue;
    if (y > H * 0.7 && R() < 0.5) continue;
    trees.push([x, y]);
  }
  trees.sort((a, b) => a[1] - b[1]).forEach(([x, y]) => {
    const k = (y - fy(x)) / (H - fy(x)); const s = (6 + k * 22) * g.sc;
    cx.fillStyle = tone('#2b4733', p.haze, 0.24 * (1 - k), tn);
    for (let j = 0; j < 3; j++) { const w = s * (0.42 + j * 0.2); const yy = y - s * (1 - j * 0.3); cx.beginPath(); cx.moveTo(x, yy - s * 0.55); cx.lineTo(x - w / 2, yy + s * 0.15); cx.lineTo(x + w / 2, yy + s * 0.15); cx.closePath(); cx.fill(); }
    cx.fillStyle = `rgba(160,200,150,${0.07 * tn})`; cx.beginPath(); cx.moveTo(x, y - s * 1.5); cx.lineTo(x + s * 0.25, y - s * 0.7); cx.lineTo(x, y - s * 0.7); cx.closePath(); cx.fill();
  });

  // Rim light on the crest, mist, grain, and scrims so text reads.
  cx.beginPath();
  for (let x = 0; x <= W + 4; x += 4) { if (x) cx.lineTo(x, fy(x)); else cx.moveTo(x, fy(x)); }
  cx.strokeStyle = `rgba(225,238,230,${0.2 * tn})`; cx.lineWidth = 1.2; cx.stroke();
  [[0.5, 0.12], [0.86, 0.18]].forEach(([yy, al]) => {
    const m = cx.createLinearGradient(0, H * (yy - 0.09), 0, H * (yy + 0.09));
    m.addColorStop(0, 'rgba(0,0,0,0)'); m.addColorStop(0.5, p.haze); m.addColorStop(1, 'rgba(0,0,0,0)');
    cx.globalAlpha = al; cx.fillStyle = m; cx.fillRect(0, H * (yy - 0.09), W, H * 0.18); cx.globalAlpha = 1;
  });
  const nc = document.createElement('canvas'); nc.width = 128; nc.height = 128;
  const nx = nc.getContext('2d'); const id = nx.createImageData(128, 128);
  for (let i = 0; i < id.data.length; i += 4) { const v = R() * 255; id.data[i] = v; id.data[i + 1] = v; id.data[i + 2] = v; id.data[i + 3] = 255; }
  nx.putImageData(id, 0, 0);
  cx.globalAlpha = 0.045; cx.fillStyle = cx.createPattern(nc, 'repeat'); cx.fillRect(0, 0, W, H); cx.globalAlpha = 1;
  gr = cx.createLinearGradient(0, 0, 0, Math.min(190, H * 0.3)); gr.addColorStop(0, 'rgba(7,11,22,.55)'); gr.addColorStop(1, 'rgba(7,11,22,0)');
  cx.fillStyle = gr; cx.fillRect(0, 0, W, Math.min(190, H * 0.3));
  gr = cx.createLinearGradient(0, H - 110, 0, H); gr.addColorStop(0, 'rgba(7,11,22,0)'); gr.addColorStop(1, 'rgba(7,11,22,.5)');
  cx.fillStyle = gr; cx.fillRect(0, H - 110, W, 110);
}
