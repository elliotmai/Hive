/** A few drops down the glass, over the painting and under everything you touch. CSS only (rain.css), and gone with reduced motion. */
const DROPS = [3, 11, 17, 26, 34, 41, 49, 55, 63, 70, 78, 84, 91, 97].map((x, i) => ({
  left: `${x}%`, height: `${60 + ((i * 37) % 70)}px`, opacity: 0.16 + ((i * 7) % 5) * 0.05,
  animationDuration: `${(1.5 + ((i * 13) % 11) / 10).toFixed(2)}s`, animationDelay: `-${((i * 29) % 23) / 10}s`,
}));
export function Rain() {
  return <div className="rain" aria-hidden="true">{DROPS.map((d) => <i key={d.left} style={d} />)}</div>;
}
