import { useCallback, useEffect, useRef, useState } from 'react';
import { callApi } from '@/data/api';
import { todayKey } from './tasksModel';

/**
 * Smart add for a typed box. While you type, `local` (our own rules, instant)
 * is what the preview shows; a moment after you stop, Claude reads the text
 * (/api/smart-add) and its items replace them. `settle()` is what Add saves:
 * Claude's items for exactly what is in the box now (waiting for them if they
 * are still on the way), or `local` when Claude can't be reached.
 *
 * Returns { items, pending, claude, settle, refresh }; `refresh()` reads it now.
 */
const PAUSE_MS = 600;

export function useSmartAdd(kind, text, local, extra) {
  const asked = useRef(new Map()); // text → promise of items, or null when Claude couldn't
  const [got, setGot] = useState({ text: '', items: null });
  const clean = text.trim();
  const localRef = useRef(local);
  localRef.current = local;
  const extraRef = useRef(extra);
  extraRef.current = extra;

  const ask = useCallback((t) => {
    if (!asked.current.has(t)) {
      asked.current.set(t, callApi('/api/smart-add', { method: 'POST', body: { kind, text: t, today: todayKey(), ...extraRef.current } })
        .then((r) => (r.ok && Array.isArray(r.data?.items) && r.data.items.length ? r.data.items : null))
        .catch(() => null));
    }
    return asked.current.get(t);
  }, [kind]);

  useEffect(() => {
    if (clean.length < 3) return undefined;
    const id = setTimeout(() => { ask(clean).then((items) => setGot({ text: clean, items })); }, PAUSE_MS);
    return () => clearTimeout(id);
  }, [clean, ask]);

  const have = got.text === clean && got.items;
  const settled = got.text === clean;
  const settle = useCallback(async () => {
    const items = clean.length >= 3 ? await ask(clean) : null;
    return items || localRef.current;
  }, [clean, ask]);
  // Don't wait for the pause: read it now and show it, so Add never saves what wasn't previewed.
  const refresh = useCallback(async () => { const items = clean.length >= 3 ? await ask(clean) : null; setGot({ text: clean, items }); }, [clean, ask]);
  return { refresh, items: have ? got.items : local, pending: clean.length >= 3 && !settled, claude: Boolean(have), settle };
}
