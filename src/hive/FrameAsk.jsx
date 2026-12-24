import { useEffect, useState } from 'react';
import { OPEN_ACCOUNT } from '@/components/board/bits';
import { AskPanel } from './shell/AskPanel';
import { askConfig, askFor, canAsk } from './shell/askApi';
import { CATALOG } from '@/config/catalog';

/*
 * Ask Hive for an app in its own repo (a frame Hive opened). The app can't reach Hive's sign-in, so it asks Hive
 * to show the Ask panel over it: app → Hive { type: 'hive:ask-open', app, text }. Hive answers only a frame it
 * opened, from that app's own address, and names the app by that frame (never by what the message says).
 * When something was saved Hive tells the app: Hive → app { type: 'hive:ask', saved: true }.
 */
const frames = () => [...document.querySelectorAll('iframe[data-app]')];
const originOf = (id) => { try { return new URL(CATALOG[id].url).origin; } catch { return null; } };

export function FrameAsk() {
  const [open, setOpen] = useState(null); // { app, text, source }
  useEffect(() => {
    const on = (e) => {
      if (e.data?.type === 'hive:open-account') { // a framed app (Calendar) asks Hive to open the account sheet on a page
        const g = frames().find((x) => x.contentWindow === e.source);
        if (g?.dataset.app && e.origin === originOf(g.dataset.app) && e.data.page === 'gaccounts') window.dispatchEvent(new CustomEvent(OPEN_ACCOUNT, { detail: { page: 'gaccounts' } }));
        return;
      }
      if (e.data?.type === 'hive:open-url') { // a framed app sends the person to Google's consent screen (it can't be framed)
        const g = frames().find((x) => x.contentWindow === e.source);
        if (g?.dataset.app && e.origin === originOf(g.dataset.app) && typeof e.data.url === 'string' && e.data.url.startsWith('https://accounts.google.com/')) window.location.assign(e.data.url);
        return;
      }
      if (e.data?.type !== 'hive:ask-open') return;
      const f = frames().find((x) => x.contentWindow === e.source);
      const app = f?.dataset.app;
      if (!app || e.origin !== originOf(app) || !canAsk(app)) return;
      setOpen({ app, text: typeof e.data.text === 'string' ? e.data.text.slice(0, 2000) : '', source: e.source, origin: e.origin });
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, []);
  if (!open) return null;
  return (
    <AskPanel key={`${open.app}:${open.text}`} {...askConfig(open.app)} {...askFor(open.app)} initialText={open.text}
      onChanged={() => open.source.postMessage({ type: 'hive:ask', v: 1, saved: true }, open.origin)}
      onClose={() => setOpen(null)} />
  );
}
