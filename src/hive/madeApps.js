import { useEffect, useState } from 'react';
import { setMadeApps } from '@/config/catalog';
import { APP_KEY } from '@/config/app';
import { accountsOn, supabase } from './account';

/*
 * The apps you made in Live Canvas, kept in Hive's catalog. The last list is
 * kept on this device and put in the catalog before anything draws, so the
 * icons are there at once and an address like #made:… opens straight away.
 */
const KEY = `${APP_KEY}.hive.made`;
const EVERY = 5 * 60_000;

const saved = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const save = (v) => { try { v ? localStorage.setItem(KEY, JSON.stringify(v)) : localStorage.removeItem(KEY); } catch { /* ignore */ } };

if (accountsOn) setMadeApps(saved().apps);

/** Reads the list on sign-in, on coming back to Hive and every few minutes. The number changes when the list does. */
export function useMadeApps(userId, ready) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!accountsOn || !ready) return undefined;
    const put = (apps, who) => { save(who && { who, apps }); if (setMadeApps(apps)) setN((x) => x + 1); };
    if (!userId) { put([], null); return undefined; }
    if (saved().who !== userId) put([], userId); // someone else's apps are never shown, not even while loading
    let live = true;
    let last = 0;
    const read = async () => {
      if (document.hidden || Date.now() - last < 15_000) return;
      last = Date.now();
      try {
        const { data, error } = await (await supabase()).schema('core').rpc('canvas_home');
        if (live && !error && Array.isArray(data)) put(data, userId);
      } catch { /* offline: the saved list stands */ }
    };
    read();
    const t = setInterval(read, EVERY);
    document.addEventListener('visibilitychange', read);
    window.addEventListener('focus', read);
    return () => { live = false; clearInterval(t); document.removeEventListener('visibilitychange', read); window.removeEventListener('focus', read); };
  }, [userId, ready]);
  return n;
}
