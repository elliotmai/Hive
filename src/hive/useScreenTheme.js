import { useEffect, useRef } from 'react';
import { APP_KEY } from '@/config/app';
import { pickedForMe } from './account';
import { THEMES } from './themes';

const SEEN = `${APP_KEY}.hive.screenTheme`; // the last pick this screen put on

/**
 * A household screen (the TV, the fridge tablet) wears the theme its owner picks for it in
 * Settings, Household screen, on their own phone. Asked for once a minute; `put(id)` gets each
 * new pick once, so a theme picked on the screen itself afterwards stays.
 */
export function useScreenTheme(isScreen, put) {
  const fn = useRef(put);
  fn.current = put;
  useEffect(() => {
    if (!isScreen) return undefined;
    let alive = true;
    const ask = async () => {
      if (document.hidden) return;
      try {
        const id = await pickedForMe();
        if (!alive || !id || !THEMES[id] || id === localStorage.getItem(SEEN)) return;
        localStorage.setItem(SEEN, id);
        fn.current(id);
      } catch { /* offline: the next minute asks again */ }
    };
    ask();
    const timer = setInterval(ask, 60_000);
    document.addEventListener('visibilitychange', ask);
    return () => { alive = false; clearInterval(timer); document.removeEventListener('visibilitychange', ask); };
  }, [isScreen]);
}
