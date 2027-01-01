/**
 * Hive TV's solar system, as paper lanterns over the rooftops: Hive is the
 * big lantern in the middle and every project is a lantern on a slow, tilted
 * orbit round it, with its app's own symbol cut into the paper. A lantern is
 * lit in the color of whose move it is (pink: waiting on you, peach: Claude
 * is working, aqua: done today) and dark when nothing is going on. Its
 * sessions hang round it as small lamps in the same colors.
 *
 * Plain canvas 2D on a see-through canvas, so the painting behind shows. Every
 * lantern, lamp and label is drawn once into its own small image, so a frame
 * is only image draws: easy on a TV stick. No shadowBlur, ever.
 * makeSolar(canvas, W, H, dpr, glyphs) returns { draw(t, planets, fires, still), refresh() };
 * `glyphs` is a Map of glyph name to Path2D list, on Phosphor's 256 grid.
 */
const TAU = Math.PI * 2;

const canvasOf = (w, h) => {
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  return [c, c.getContext('2d')];
};

/** Paper lit from inside: [heart, paper, glow]. Unlit paper has no glow. */
const PAPER = {
  you: ['#ffeaf4', '#ff7dbb', '255,98,173'],
  claude: ['#fff3e6', '#ffa066', '255,150,84'],
  nothing: ['#eafffc', '#5fe8dc', '95,232,220'],
  off: ['#2b4454', '#1b2f3d', null],
};
const INK = '#2a0f0c', CAP = '#14101a';

/** The outline of a lantern: flat ends, full sides. */
function lanternPath(k, r) {
  const w = r, h = r * 0.94, e = r * 0.62;
  k.beginPath();
  k.moveTo(-e, -h);
  k.lineTo(e, -h);
  k.bezierCurveTo(w * 1.08, -h * 0.8, w * 1.08, h * 0.8, e, h);
  k.lineTo(-e, h);
  k.bezierCurveTo(-w * 1.08, h * 0.8, -w * 1.08, -h * 0.8, -e, -h);
  k.closePath();
}

/** One lantern, `r` CSS pixels from its middle to its side, in its own image. */
function drawLantern(r, dpr, tone, { paths = null, word = '', glow = 2.1 } = {}) {
  const [heart, paper, light] = PAPER[tone] || PAPER.off;
  const half = Math.ceil(r * (light ? glow : 1.3) * dpr) + 2;
  const [c, k] = canvasOf(half * 2, half * 2);
  k.setTransform(dpr, 0, 0, dpr, half, half);
  if (light) {
    const g = k.createRadialGradient(0, 0, r * 0.7, 0, 0, r * glow);
    g.addColorStop(0, `rgba(${light},0.5)`); g.addColorStop(0.45, `rgba(${light},0.17)`); g.addColorStop(1, `rgba(${light},0)`);
    k.fillStyle = g; k.beginPath(); k.arc(0, 0, r * glow, 0, TAU); k.fill();
  }
  k.save();
  lanternPath(k, r); k.clip();
  const g = k.createRadialGradient(0, r * 0.1, 0, 0, 0, r * 1.15);
  g.addColorStop(0, heart); g.addColorStop(0.75, paper); g.addColorStop(1, paper);
  k.fillStyle = g; k.fillRect(-r * 1.1, -r, r * 2.2, r * 2);
  k.strokeStyle = light ? 'rgba(60,16,20,0.16)' : 'rgba(150,200,215,0.12)'; k.lineWidth = Math.max(1, r * 0.03);
  for (let y = -0.62; y < 0.7; y += 0.25) { // the bamboo ribs
    k.beginPath(); k.moveTo(-r * 1.1, y * r); k.quadraticCurveTo(0, y * r + r * 0.05, r * 1.1, y * r); k.stroke();
  }
  k.restore();
  k.fillStyle = CAP;
  for (const y of [-r * 1.02, r * 0.84]) { k.beginPath(); k.roundRect(-r * 0.66, y, r * 1.32, r * 0.18, r * 0.06); k.fill(); }
  if (paths) {
    const size = r * 1.08;
    k.save(); k.translate(-size / 2, -size / 2); k.scale(size / 256, size / 256);
    k.fillStyle = light ? INK : 'rgba(190,220,228,0.72)';
    for (const p of paths) k.fill(p);
    k.restore();
  }
  if (word) {
    k.fillStyle = INK; k.textAlign = 'center'; k.textBaseline = 'middle';
    k.font = `700 ${Math.round(r * 0.62)}px "Kaisei Decol", serif`;
    k.fillText(word, 0, r * 0.03);
  }
  return { c, h: half / dpr };
}

export function makeSolar(canvas, W, H, dpr = 1, glyphs = new Map()) {
  const x = canvas.getContext('2d');
  const SUN_R = 74, LAMP_R = 8;
  const cx = W / 2, cy = H / 2 - 50;
  const lanterns = new Map(); // size + tone + glyph → a lantern
  const labels = new Map(); // name + dim → the label
  let back = null, backKey = ''; // the orbits

  /** Drop everything drawn so far (the fonts or the symbols have just arrived). */
  const refresh = () => { lanterns.clear(); labels.clear(); };

  function lanternOf(r, tone, opts, id) {
    const key = `${r}|${tone}|${id}`;
    if (!lanterns.has(key)) {
      if (lanterns.size > 300) lanterns.clear();
      lanterns.set(key, drawLantern(r, dpr, tone, opts));
    }
    return lanterns.get(key);
  }
  const put = (l, px, py, k = 1) => x.drawImage(l.c, px - l.h * k, py - l.h * k, l.h * 2 * k, l.h * 2 * k);

  function drawSunNow(t, tone) {
    put(lanternOf(SUN_R, tone, { word: 'Hive', glow: 3 }, 'sun'), cx, cy, 1 + 0.012 * Math.sin(t / 2300));
  }

  function labelOf(name, dim) {
    const id = `${dim ? 1 : 0}|${name}`;
    let l = labels.get(id);
    if (!l) {
      const font = `${dim ? '500 18px' : '700 24px'} "Zen Maru Gothic", sans-serif`;
      x.font = font;
      const w = Math.ceil(x.measureText(name).width) + 12, hgt = dim ? 30 : 40;
      const [c, k] = canvasOf(Math.ceil(w * dpr), Math.ceil(hgt * dpr));
      k.setTransform(dpr, 0, 0, dpr, 0, 0);
      k.font = font; k.textAlign = 'center'; k.textBaseline = 'alphabetic'; k.lineJoin = 'round';
      const base = dim ? 21 : 28;
      k.lineWidth = 5; k.strokeStyle = `rgba(5,18,32,${dim ? 0.6 : 0.82})`; k.strokeText(name, w / 2, base);
      k.fillStyle = dim ? '#a9c3cc' : '#f1f7f3'; k.fillText(name, w / 2, base);
      l = { c, w, h: hgt, base };
      if (labels.size > 200) labels.clear();
      labels.set(id, l);
    }
    return l;
  }

  /** The orbits, drawn again only when the planets change. */
  function backdrop(planets) {
    const seen = new Map(); // rx → the orbit, dim only if every planet on it is
    for (const p of planets) seen.set(p.rx, { rx: p.rx, ry: p.ry, dim: (seen.get(p.rx)?.dim ?? true) && p.dim });
    const orbits = [...seen.values()];
    const id = orbits.map((o) => `${o.rx.toFixed(1)}${o.dim ? 'd' : ''}`).join(',');
    if (back && id === backKey) return back;
    if (!back) back = canvasOf(Math.round(W * dpr), Math.round(H * dpr));
    const [c, k] = back;
    k.setTransform(dpr, 0, 0, dpr, 0, 0);
    k.clearRect(0, 0, W, H);
    k.lineWidth = 2; k.setLineDash([3, 9]); k.lineCap = 'round';
    for (const o of orbits) {
      k.strokeStyle = `rgba(178,222,235,${o.dim ? 0.2 : 0.36})`;
      k.beginPath(); k.ellipse(cx, cy, o.rx, o.ry, 0, 0, TAU); k.stroke();
    }
    backKey = id;
    return [c, k];
  }

  /**
   * One frame. `list` is planets() from tvModel ({ id, key, name, active,
   * tone, glyph, moons: [{ id, tone }] }); `fires` the planets that just reported
   * ({ id, t0 }).
   */
  function draw(t, list, fires = [], still = false) {
    const time = still ? 0 : t;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, canvas.width, canvas.height);

    // Hive's own project is the lantern in the middle.
    const sun = list.find((p) => p.style?.sun);
    const n = list.length - (sun ? 1 : 0) || 1;
    const maxRx = W / 2 - 85;
    const TILT = 0.6; // how far we look down on the plane
    const bodies = [];
    // A few shared orbits rather than one per planet, so planets never pile up:
    // planets on one orbit are spaced evenly round it, and
    // each orbit takes a share in proportion to its length. Name order, so a
    // planet keeps its place as activity reshuffles the list.
    const sorted = list.filter((p) => p !== sun).sort((p, q) => String(p.key || p.id).localeCompare(String(q.key || q.id)));
    const K = Math.min(4, Math.max(1, Math.ceil(n / 8)));
    const radii = K === 1 ? [150 + (maxRx - 150) * 0.55] : Array.from({ length: K }, (_, k) => 210 + (maxRx - 210) * k / (K - 1));
    const total = radii.reduce((a, r) => a + r, 0);
    const counts = radii.map((r) => Math.floor(n * r / total));
    for (let k = K - 1, left = n - counts.reduce((a, c) => a + c, 0); left > 0; k = (k - 1 + K) % K, left--) counts[k]++; // spares go outermost first
    const slot = []; // planet index → [orbit, place on it, planets on it]
    counts.forEach((c, k) => { for (let j = 0; j < c; j++) slot.push([k, j, c]); });
    const crowd = n > 14 ? Math.sqrt(14 / n) : 1; // a full sky draws them a little smaller
    const lamps = (moons, px, py, far, flat, scale, seed, depth) => (moons || []).forEach((m, j) => {
      const md = far + j * 11;
      const b = time * (0.0009 / (1 + j * 0.4)) + j * 2.1 + seed;
      bodies.push({ kind: 'moon', id: m.id, mx: px + Math.cos(b) * md, my: py + Math.sin(b) * md * flat, mr: LAMP_R * scale, k: scale, tone: m.tone || 'claude', depth: depth + Math.sin(b) * 0.05 });
    });
    lamps(sun?.moons, cx, cy, SUN_R * 1.45, 0.4, 1, 0, 0);
    sorted.forEach((pl, i) => {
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
      const full = Math.round(31 * Math.min(1.25, Math.max(0.85, pl.style?.size || 1)) * crowd); // its fixed size: activity shows in its light and lamps
      const rad = full * scale;
      const body = {
        kind: 'planet', id: pl.id, name: pl.name, px, py: py + Math.sin(time / 1700 + seed) * 2.5, rad, full, k: scale, depth, rx, ry,
        dim: Boolean(pl.dim), tone: pl.dim ? 'off' : pl.tone || 'claude', glyph: pl.style?.glyph || 'box',
      };
      bodies.push(body);
      lamps(pl.moons, px, py, rad * 1.55, 0.45, scale, seed, depth);
    });

    x.drawImage(backdrop(bodies.filter((b) => b.kind === 'planet'))[0], 0, 0);
    x.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Far side first, then the sun, then the near side.
    bodies.sort((a, b) => a.depth - b.depth);
    let sunDrawn = false;
    for (const b of bodies) {
      if (!sunDrawn && b.depth >= 0) { drawSunNow(t, sun?.tone || 'claude'); sunDrawn = true; }
      if (b.kind === 'planet') put(lanternOf(b.full, b.tone, { paths: glyphs.get(b.glyph) }, b.glyph), b.px, b.py, b.k);
      else put(lanternOf(LAMP_R, b.tone, { glow: 2.6 }, 'lamp'), b.mx, b.my, b.k);
    }
    if (!sunDrawn) drawSunNow(t, sun?.tone || 'claude');

    // Labels, always on top.
    for (const b of bodies) {
      if (b.kind !== 'planet' || !b.name) continue;
      const l = labelOf(b.name, b.dim);
      const ly = b.py + b.rad + (b.dim ? 20 : 30);
      const lx = Math.min(W - l.w / 2, Math.max(l.w / 2, b.px)); // kept on screen at the edges
      x.drawImage(l.c, lx - l.w / 2, ly - l.base, l.w, l.h);
    }

    // Firings (tvModel fireFor): light from one body to another, a comet on
    // a gentle curve; a moon to its planet in its own color, anything into
    // the sun warm white, something learned peach, one project to another
    // pink. A subagent's firing is a ring pulsing out from its moon.
    const where = new Map([['sun', { x: cx, y: cy, r: SUN_R }]]);
    if (sun) where.set(sun.id, where.get('sun'));
    for (const b of bodies) {
      if (b.kind === 'planet') where.set(b.id, { x: b.px, y: b.py, r: b.rad });
      else where.set(b.id, { x: b.mx, y: b.my, r: b.mr });
    }
    for (const f of fires) {
      const k = (t - f.t0) / 1500;
      if (k < 0 || k > 1) continue;
      const A = where.get(f.from), B = where.get(f.to);
      if (!A || !B) continue;
      const col = f.kind === 'agent' ? '143,243,236' : f.kind === 'link' ? '255,150,200' : f.kind === 'brain' ? '255,176,120' : f.to === 'sun' ? '255,232,208' : '156,214,255';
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

  return { draw, refresh };
}
