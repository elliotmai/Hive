/*
 * The plug request queue, as Home Assistant at home sees it: /api/plugs.
 * Home Assistant calls out; nothing at home is reachable from here.
 *
 *   GET  /api/plugs?wait=8        take waiting requests (each once). With wait
 *                                 (1-8 seconds) it holds until one arrives.
 *   POST /api/plugs/report        {id, ok, changed, detail}: what happened.
 *
 * Sign in with `Authorization: Bearer <PLUG_QUEUE_KEY>`. That key can do
 * nothing but these two calls, for the household PLUG_HOUSEHOLD_ID. Requests
 * are on or off for three fixed plugs and are dropped after 30 seconds.
 * Docs: docs/alexa-plugs.md.
 */
import { timingSafeEqual } from 'node:crypto';

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const UUID = /^[0-9a-fA-F-]{36}$/;
export const MAX_WAIT_S = 8;

const same = (a, b) => {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

export function rpcStore(call) {
  const rpc = async (fn, args) => {
    const res = await call(`/rest/v1/rpc/${fn}`, { method: 'POST', headers: { 'content-type': 'application/json', 'content-profile': 'brain', 'accept-profile': 'brain' }, body: JSON.stringify(args) });
    if (!res.ok) throw new Error(`${fn} answered ${res.status}`);
    return res.json();
  };
  return { collect: (hid) => rpc('plug_collect', { hid }), report: (args) => rpc('plug_report', args) };
}

export async function handlePlugs(req, { env = {}, store, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  if (!env.PLUG_QUEUE_KEY || !UUID.test(String(env.PLUG_HOUSEHOLD_ID || ''))) return json(503, { error: 'The plug queue is not set up.' });
  const given = /^Bearer (.+)$/.exec(req.headers.get('authorization') || '')?.[1] || '';
  if (!same(given, env.PLUG_QUEUE_KEY)) return json(401, { error: 'Not allowed.' });
  const hid = env.PLUG_HOUSEHOLD_ID;
  const path = new URL(req.url).pathname.replace(/\/+$/, '');

  try {
    if (path === '/api/plugs/report') {
      if (req.method !== 'POST') return json(405, { error: 'POST only' });
      const b = await req.json().catch(() => null);
      if (!b || !UUID.test(String(b.id || '')) || typeof b.ok !== 'boolean') return json(400, { error: 'Send {id, ok, changed, detail}.' });
      const saved = await store.report({ rid: b.id, hid, ok: b.ok, did_change: typeof b.changed === 'boolean' ? b.changed : null, note: String(b.detail || '').slice(0, 200) });
      return json(saved ? 200 : 409, saved ? { ok: true } : { error: 'That request is not waiting for a report.' });
    }
    if (path === '/api/plugs') {
      if (req.method !== 'GET') return json(405, { error: 'GET only' });
      const wait = Math.min(Math.max(Number(new URL(req.url).searchParams.get('wait')) || 0, 0), MAX_WAIT_S);
      const end = Date.now() + wait * 1000;
      for (;;) {
        const rows = await store.collect(hid);
        if (rows.length || Date.now() >= end) return json(200, { requests: rows.map((r) => ({ id: r.id, plug: r.plug, action: r.action, created: r.created_at, expires: r.expires_at })) });
        await sleep(700);
      }
    }
    return json(404, { error: 'Not found' });
  } catch (e) {
    console.error('[plugs]', e.message);
    return json(502, { error: 'The queue could not be reached.' });
  }
}
