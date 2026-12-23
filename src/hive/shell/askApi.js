import { hiveSession } from '@/hive/account';
import { CATALOG } from '@/config/catalog';

/*
 * How Hive's own apps reach Ask Hive (netlify/functions/ask.mjs): the person's
 * Hive session, a streamed answer when the browser can, and a plain one when
 * not. AskPanel gets these functions and knows nothing else about Hive.
 */
const EXAMPLES = {
  wander: ['Nate and I are going to Tampa the 30th to the 3rd', 'The movie time has changed to 8:15', 'When are Zane and I both free?'],
  kitchenhub: ['What can I make with what is expiring?', 'Plan Thursday dinner', 'We are out of eggs'],
  galaxyfarm: ['Which cows are due in group 3?', 'Who is bringing cattle Friday?', 'Add chore: feed bulls, Dad'],
  notes: ['What was the gate code?', 'Tick milk on my grocery list', 'Pin the farm list'],
  hivetasks: ['What is due this week?', 'Move the hay tasks to Monday', 'Find a time with Katy'],
  calendar: ['What is on Friday?', 'When are we both free next week?', 'Remember Mom is Linda'],
  folks: ['Whose birthday is this month?', 'What gift ideas do I have for Mom?'],
  flights: ['Watch Denver to Tampa in March under $250', 'Which watches are on?'],
  finances: ['Where could I pay less?', 'What do I pay for streaming?'],
  jobs: ['Where do things stand?', 'What needs a follow-up?', 'Draft a follow-up for my newest application'],
  auctions: ['Watch for a gooseneck trailer under $4,000', 'What am I watching for?'],
};

export const canAsk = (app) => app in EXAMPLES;
export const askConfig = (app) => ({ app, title: `Ask ${CATALOG[app]?.name || 'Hive'}`, color: CATALOG[app]?.color, examples: EXAMPLES[app] || [] });

async function call(path, { method = 'POST', body, stream, onStatus } = {}) {
  const once = async (fresh) => {
    const s = await hiveSession({ fresh });
    if (!s) throw new Error('Sign in to Hive to ask.');
    return fetch(path, {
      method,
      headers: { authorization: `Bearer ${s.token}`, ...(body ? { 'content-type': 'application/json' } : {}), ...(stream ? { accept: 'application/x-ndjson' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  };
  let res = await once(false);
  if (res.status === 401) res = await once(true);
  if (stream && res.ok && (res.headers.get('content-type') || '').includes('ndjson') && res.body) {
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    let last = null;
    for (;;) {
      const { value, done } = await reader.read();
      buf += dec.decode(value || new Uint8Array(), { stream: !done });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        const msg = JSON.parse(line);
        if (msg.status) onStatus?.(msg.status); else last = msg;
      }
      if (done) break;
    }
    if (!last || last.error) throw new Error(last?.error || 'Hive couldn’t answer that.');
    return last;
  }
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error || 'Hive couldn’t answer that.');
  return out;
}

export const askFor = (app) => ({
  ask: ({ messages, images }, onStatus) => call('/api/ask', { body: { app, messages, images }, stream: true, onStatus }),
  confirm: (draft_id) => call('/api/ask/confirm', { body: { draft_id } }),
  facts: async () => (await call('/api/ask/facts', { method: 'GET' })).facts,
  forget: (id) => call('/api/ask/facts', { method: 'DELETE', body: { id } }),
});
