import { useEffect, useSyncExternalStore } from 'react';

/**
 * Open and closed memory for every fold in the Workshop (bench sections, ideas, interests, journal days, ...).
 * One small store: each fold has an id like "bench:turning-over" and a default; what the person last chose is kept
 * in localStorage so the page comes back the way they left it. "Expand all" and "Collapse all" act on every fold
 * whose id starts with a scope prefix ("bench:") that is on the page right now.
 */
export const FOLD_KEY = 'wren.fold.v1';

export function createFoldStore(storage) {
  let state = {};
  try { state = JSON.parse(storage?.getItem(FOLD_KEY)) || {}; } catch { state = {}; }
  if (typeof state !== 'object' || Array.isArray(state)) state = {};
  const subs = new Set();
  const seen = new Map(); // id -> default, for folds currently mounted
  const save = () => { try { storage?.setItem(FOLD_KEY, JSON.stringify(state)); } catch { /* private mode: it just won't be remembered */ } };
  const tell = () => subs.forEach((f) => f());
  return {
    get: (id, def) => (id in state ? state[id] === true : def),
    set(id, open) { if (state[id] === open) return; state = { ...state, [id]: open }; save(); tell(); },
    /** Open or close every mounted fold under the prefix. */
    setAll(prefix, open) {
      const next = { ...state };
      for (const id of seen.keys()) if (id.startsWith(prefix)) next[id] = open;
      state = next; save(); tell();
    },
    mount(id, def) { seen.set(id, def); tell(); return () => { seen.delete(id); tell(); }; },
    subscribe(f) { subs.add(f); return () => subs.delete(f); },
    /** How many mounted folds under the prefix are open, and how many there are. */
    count(prefix) {
      let open = 0; let all = 0;
      for (const [id, def] of seen) if (id.startsWith(prefix)) { all += 1; if (id in state ? state[id] === true : def) open += 1; }
      return { open, all };
    },
  };
}

const store = createFoldStore(typeof localStorage === 'undefined' ? null : localStorage);

/** [open, setOpen] for one fold. */
export function useFold(id, def = false) {
  const open = useSyncExternalStore(store.subscribe, () => store.get(id, def), () => def);
  useEffect(() => store.mount(id, def), [id, def]);
  return [open, (v) => store.set(id, v)];
}

export const setAllFolds = (prefix, open) => store.setAll(prefix, open);

/** { open, all } for the folds under a prefix, live. */
export function useFoldCount(prefix) {
  const key = useSyncExternalStore(store.subscribe, () => { const c = store.count(prefix); return `${c.open}/${c.all}`; }, () => '0/0');
  const [open, all] = key.split('/').map(Number);
  return { open, all };
}
