/**
 * What moves over a painted world's home screen, over the painting and under everything you
 * touch: rain down the glass, fireflies, bubbles, snow. Transforms and opacity only (world.css),
 * still behind an open app, and gone with reduced motion. `kind` is the theme's `world`.
 */
const COUNT = { rain: 14, fireflies: 16, bubbles: 13, snow: 30 };
const spread = (i, n) => ((i * 61.8 + 7) % 100).toFixed(1) * 1 || n;
const ONE = {
  rain: (i) => ({ height: `${60 + ((i * 37) % 70)}px`, opacity: 0.16 + ((i * 7) % 5) * 0.05, animationDuration: `${(1.5 + ((i * 13) % 11) / 10).toFixed(2)}s`, animationDelay: `-${((i * 29) % 23) / 10}s` }),
  fireflies: (i) => ({ top: `${38 + ((i * 23) % 55)}%`, '--w': `${20 + ((i * 17) % 50)}px`, animationDuration: `${7 + ((i * 5) % 7)}s, ${2.4 + ((i * 7) % 5) * 0.5}s`, animationDelay: `-${(i * 13) % 12}s, -${((i * 11) % 30) / 10}s` }),
  bubbles: (i) => { const s = 6 + ((i * 7) % 14); return { width: `${s}px`, height: `${s}px`, animationDuration: `${11 + ((i * 5) % 9)}s`, animationDelay: `-${(i * 17) % 20}s` }; },
  snow: (i) => { const s = 3 + ((i * 3) % 4); return { width: `${s}px`, height: `${s}px`, opacity: 0.5 + ((i * 7) % 5) * 0.1, '--w': `${((i * 31) % 90) - 45}px`, animationDuration: `${9 + ((i * 5) % 9)}s`, animationDelay: `-${(i * 7) % 18}s` }; },
};
const made = {};
const bits = (kind) => (made[kind] ||= Array.from({ length: COUNT[kind] }, (_, i) => ({ left: `${spread(i, 50)}%`, ...ONE[kind](i) })));

export function Weather({ kind }) {
  if (!ONE[kind]) return null;
  return <div className={`weather ${kind}`} aria-hidden="true">{bits(kind).map((d, i) => <i key={i} style={d} />)}</div>;
}
