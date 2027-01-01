import { isWorld } from './shell/theme';

/**
 * A finished chore's lamp goes out, and its lantern floats up over the
 * rooftops (painted worlds only): one small glowing lantern from where you tapped, then gone.
 */
export function releaseLantern(from) {
  if (!isWorld() || !from?.getBoundingClientRect || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  const r = from.getBoundingClientRect();
  const el = document.createElement('i');
  el.className = 'sky-lantern';
  el.style.left = `${r.left + r.width / 2 - 13}px`;
  el.style.top = `${r.top + r.height / 2 - 16}px`;
  document.body.appendChild(el);
  const up = -(r.top + 80), drift = r.left > window.innerWidth / 2 ? -46 : 46;
  const a = el.animate?.([
    { transform: 'translate(0, 0) scale(.7)', opacity: 1 },
    { transform: `translate(${drift * 0.3}px, ${up * 0.4}px) scale(1.15)`, opacity: 1, offset: 0.45 },
    { transform: `translate(${drift}px, ${up}px) scale(.6)`, opacity: 0 },
  ], { duration: 2200, easing: 'cubic-bezier(.3, 0, .4, 1)' });
  if (!a) { el.remove(); return; }
  a.finished.then(() => el.remove(), () => el.remove());
}
