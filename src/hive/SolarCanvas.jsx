import { useEffect, useRef } from 'react';
import { makeSolar as makeLanterns } from './tvSolar';
import { makeSolar as makeSpace } from './tvSolarSpace';
import { GLYPHS } from './glyphs';

const HOP_MS = 700, FIRE_MS = 1500;

/**
 * The brain's solar system as Hive TV draws it. `space`: the original, planets
 * and moons round a living sun (tvSolarSpace.js). Otherwise (tvSolar.js), in
 * the painted worlds: every project a paper lantern on a slow, tilted orbit round Hive, quiet ones unlit, live
 * sessions as small lamps in the color of whose move it is, and a comet
 * whenever something reports. `fireRef.current(hops)` fires one event's light
 * (tvModel fireFor). `maxDpr` caps the pixel density (a 4K TV stick has four
 * times the pixels to fill and no more power). `fps` frames a second; `still`
 * holds it and redraws once a second.
 */
export function SolarCanvas({ planets: list, fireRef, width, height, scale = 1, maxDpr = 2, fps = 30, still = false, space = false, className = 'tv-solar', label = 'Hive Brain solar system' }) {
  const canvas = useRef(null);
  const icons = useRef(null);
  const glyphs = useRef(new Map());
  const solar = useRef(null);
  const state = useRef({ list, fires: [] });
  state.current.list = list;
  const names = [...new Set(['box', ...list.map((p) => p.style?.glyph || 'box')])].filter((g) => GLYPHS[g]).sort();
  const wanted = names.join();

  useEffect(() => {
    if (!fireRef) return undefined;
    fireRef.current = (hops) => {
      const s = state.current;
      const t0 = performance.now();
      if (s.fires.length < 12) hops.forEach((h, i) => s.fires.push({ ...h, t0: t0 + i * HOP_MS }));
    };
    return () => { fireRef.current = null; };
  }, [fireRef]);

  // The canvas draws the icon library's own shapes, read from the hidden icons below.
  useEffect(() => {
    for (const el of icons.current?.children || []) {
      glyphs.current.set(el.dataset.glyph, [...el.querySelectorAll('path')].map((p) => new Path2D(p.getAttribute('d'))));
    }
    solar.current?.refresh?.();
  }, [wanted]);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !width || !height) return undefined;
    const dpr = Math.min(maxDpr, (window.devicePixelRatio || 1) * scale);
    c.width = Math.round(width * dpr); c.height = Math.round(height * dpr);
    solar.current = space ? makeSpace(c, width, height, dpr) : makeLanterns(c, width, height, dpr, glyphs.current);
    // A canvas can't wait for a font by itself: draw the names again once they are here.
    Promise.all(['700 46px "Kaisei Decol"', '700 24px "Zen Maru Gothic"', '500 18px "Zen Maru Gothic"'].map((f) => document.fonts?.load(f)))
      .then(() => solar.current?.refresh?.()).catch(() => {});
    const gap = still ? 1000 : 1000 / fps - 1;
    let raf = 0, last = -Infinity;
    const frame = (t) => {
      raf = requestAnimationFrame(frame);
      if (t - last < gap) return;
      last = t;
      const s = state.current;
      s.fires = s.fires.filter((f) => t - f.t0 < FIRE_MS);
      solar.current.draw(t, s.list, s.fires, still);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [width, height, scale, maxDpr, fps, still, space]);

  return (
    <>
      <canvas ref={canvas} className={className} style={{ width, height }} aria-label={label} role="img" />
      <span ref={icons} hidden>{names.map((g) => { const Glyph = GLYPHS[g]; return <span key={g} data-glyph={g}><Glyph /></span>; })}</span>
    </>
  );
}
