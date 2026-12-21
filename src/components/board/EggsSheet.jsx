import { useEffect, useState } from 'react';
import { useToast } from '@/context/ToastContext';
import { callApi } from '@/data/api';
import { X } from '@phosphor-icons/react';

/*
 * The egg count, in a popup on the board: GalaxyFarm's Egg Quick-Entry
 * without leaving Hive. Opens the moment the egg round is ticked off (on the
 * board or a widget), and logs one collection through /api/eggs
 * (netlify/functions/act.mjs → GalaxyFarm /api/board/v1/eggs), the same
 * count-only row the barn screen writes.
 *
 * Speed: the buttons work straight away. The coops and today's count load
 * alongside; a farm with one coop never waits for them, because GalaxyFarm
 * logs against its only coop when none is named.
 */
const STEPS = [1, 6, 12];
const FALLBACK_MAX = 200;
const plural = (n) => `${n} ${n === 1 ? 'egg' : 'eggs'}`;

export function EggsSheet({ onClose, onOpenFarm }) {
  const { toast } = useToast();
  const [info, setInfo] = useState(null); // null: loading
  const [error, setError] = useState('');
  const [count, setCount] = useState(0);
  const [flockId, setFlockId] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    callApi('/api/eggs').then((r) => {
      if (!live) return;
      if (!r.ok) { setError(r.data?.detail || 'Couldn’t reach GalaxyFarm'); return; }
      setInfo(r.data);
    });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const flocks = info?.flocks || [];
  const max = info?.max || FALLBACK_MAX;
  // More than one coop: pick one (the first, as GalaxyFarm's own screen does).
  const chosen = flocks.length > 1 ? (flockId || flocks[0].id) : '';
  const shown = flocks.length > 1 ? flocks.find((f) => f.id === chosen)?.today : info?.today;
  const adjust = (by) => setCount((c) => Math.min(max, Math.max(0, c + by)));

  const log = async () => {
    if (busy || count < 1) return;
    setBusy(true);
    const r = await callApi('/api/eggs', { method: 'POST', body: { count, ...(chosen ? { flockId: chosen } : {}) } });
    setBusy(false);
    if (!r.ok) { toast(r.data?.detail || 'Couldn’t log the eggs in GalaxyFarm', { type: 'error', duration: 5000 }); return; }
    const today = r.data?.today;
    toast(`Logged ${plural(count)}${today != null ? `, ${today} today` : ''}. Fix it in GalaxyFarm if it's off.`, { duration: 5000 });
    onClose();
  };

  return (
    <div className="fb-layer">
      <div className="scrim" onClick={onClose} />
      <div className="sheet eggs-sheet" role="dialog" aria-modal="true" aria-labelledby="eggsTitle">
        <div className="grab" />
        <button className="sheet-close" onClick={onClose} aria-label="Close"><X weight="bold" aria-hidden="true" /></button>
        <span className="when">GalaxyFarm</span>
        <h3 id="eggsTitle">How many eggs?</h3>
        <p className="sub">{error || (shown != null ? `${plural(shown)} collected today` : 'Loading today’s count…')}</p>

        {flocks.length > 1 && (
          <div className="egg-coops" role="radiogroup" aria-label="Coop">
            {flocks.map((f) => (
              <button key={f.id} role="radio" aria-checked={f.id === chosen} className={`egg-coop${f.id === chosen ? ' on' : ''}`} onClick={() => setFlockId(f.id)}>{f.name}</button>
            ))}
          </div>
        )}
        {info && flocks.length === 0 && <p className="sub">No flocks are set up in GalaxyFarm yet.</p>}

        <div className="egg-count" aria-live="polite">
          <span className="egg-n" key={count}>{count}</span>
          <span className="sub">{count === 1 ? 'egg' : 'eggs'} in this collection</span>
        </div>
        <div className="egg-steps">
          <button className="egg-step" data-counter disabled={busy || count === 0} onClick={() => adjust(-1)} aria-label="One fewer">−1</button>
          {STEPS.map((s) => (
            <button key={s} className="egg-step" data-counter disabled={busy || count >= max} onClick={() => adjust(s)} aria-label={`Add ${s}`}>+{s}</button>
          ))}
        </div>

        <div className="sheet-actions">
          <button className="secondary" onClick={onClose}>Not now</button>
          <button className="primary" disabled={busy || count === 0 || (info && flocks.length === 0)} onClick={log}>
            {busy ? 'Logging…' : count === 0 ? 'Count the eggs first' : `Log ${plural(count)}`}
          </button>
        </div>
        {error && onOpenFarm && <button className="text-btn egg-farm" onClick={onOpenFarm}>Open Egg Quick-Entry in GalaxyFarm</button>}
      </div>
    </div>
  );
}
