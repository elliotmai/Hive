import { AskPanel } from './shell/AskPanel';
import { askConfig, askFor, canAsk } from './shell/askApi';

/*
 * /ask?app=galaxyfarm: Ask Hive on a page of its own, for apps that live in
 * other repos. They open it in an iframe over their screen; it is signed in
 * with Hive, can start from text in the address fragment (#q=...), tells the parent when something was saved ({ type: 'hive:ask',
 * saved: true }) and when the person closes it ({ type: 'hive:ask', close: true }).
 */
const parentOrigin = () => { try { return new URL(document.referrer).origin; } catch { return null; } };
const tell = (msg) => { const o = parentOrigin(); if (o && window.parent !== window) window.parent.postMessage({ type: 'hive:ask', ...msg }, o); };

export function AskFrame() {
  const app = new URLSearchParams(window.location.search).get('app') || '';
  // What was already typed rides in the address fragment, which never reaches a server: /ask?app=galaxyfarm#q=...
  const initial = new URLSearchParams(window.location.hash.slice(1)).get('q') || '';
  if (!canAsk(app)) return <p style={{ padding: 24, font: '16px system-ui' }}>Hive can’t be asked from here yet.</p>;
  return <AskPanel framed initialText={initial} {...askConfig(app)} {...askFor(app)} onChanged={() => tell({ saved: true })} onClose={() => tell({ close: true })} />;
}
