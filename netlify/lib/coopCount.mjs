/*
 * POST /api/coop-count: how many chickens are in one picture of the coop.
 *
 * The camera and Home Assistant live at home; they send one frame after the
 * door closes and get a count back. Rules:
 *   - Bearer key, checked as a SHA-256 (COOP_COUNT_KEY_HASH); good for this call only.
 *   - Only a JPEG up to ~1.2 MB; nothing is stored, only a per-day call count
 *     (COOP_COUNT_DAILY, default 40; supabase/migrations/20270102030000).
 *   - The model is NOT told how many to expect (that would bias the count). It
 *     counts birds it can see per area in the whole frame.
 *   - Any failure is an error, never a guessed count. If the areas don't add up
 *     to the count, it says so (confident false).
 * Environment: ANTHROPIC_API_KEY, COOP_COUNT_KEY_HASH, COOP_MODEL (default claude-opus-5-6).
 */
import { createHash, timingSafeEqual } from 'node:crypto';

export const MODEL = 'claude-opus-5-6';
export const MAX_B64 = 1_600_000;
const AREAS = ['upper_roost', 'main_roost', 'floor'];
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const sha = (k) => createHash('sha256').update(String(k)).digest('hex');
const same = (a, b) => { const x = Buffer.from(a.toLowerCase()); const y = Buffer.from(b.toLowerCase()); return x.length === y.length && timingSafeEqual(x, y); };

const SYSTEM = `You count chickens in one photo from inside a coop. Look at the whole frame, uncropped, and count only birds you can actually see.
Areas:
- upper_roost: the plank at the top center.
- main_roost: the ledge across the middle. A dark bird can hide behind a hen on the left, so look carefully at dark shapes there.
- floor: the bottom left, partly cut off by the frame.
Count each bird once, in the one area it is in. Do not count shadows, feeders, nests or reflections. If a bird is only partly visible, count it if you are reasonably sure it is a chicken. If you are unsure about any bird, or the picture is too dark or blurry, say so in "note" and set "confident" to false.
Reply with JSON only, no other text: {"by_area": {"upper_roost": n, "main_roost": n, "floor": n}, "confident": true|false, "note": "one short sentence on what you saw or what you were unsure of"}`;

/** Pure: the model's reply → the answer, or throws. */
export function parseCount(text, areas = AREAS) {
  const m = /\{[\s\S]*\}/.exec(String(text || ''));
  if (!m) throw new Error('The model gave no answer.');
  let o;
  try { o = JSON.parse(m[0]); } catch { throw new Error('The model gave an unreadable answer.'); }
  const by = {};
  for (const a of areas) {
    const n = o?.by_area?.[a];
    if (!Number.isInteger(n) || n < 0 || n > 30) throw new Error(`The model gave no valid count for ${a}.`);
    by[a] = n;
  }
  return { count: Object.values(by).reduce((s, n) => s + n, 0), by_area: by, confident: o.confident === true, note: String(o.note || '').slice(0, 300) };
}

export const rpcTick = (call) => async (lim) => {
  const res = await call('/rest/v1/rpc/coop_count_tick', { method: 'POST', headers: { 'content-type': 'application/json', 'content-profile': 'brain', 'accept-profile': 'brain' }, body: JSON.stringify({ lim }) });
  if (!res.ok) throw new Error(`coop_count_tick answered ${res.status}`);
  return res.json();
};

/**
 * GET /api/coop-flock: the flock size GalaxyFarm holds for the coop, for the
 * same coop key. Read-only, one number; the counting model never sees it.
 * `flock` is brain.coop_flock's answer.
 */
export async function handleCoopFlock(req, { env = {}, flock } = {}) {
  if (!/^[0-9a-fA-F]{64}$/.test(String(env.COOP_COUNT_KEY_HASH || ''))) return json(503, { error: 'Coop counting is not set up.' });
  const given = /^Bearer (.+)$/.exec(req.headers.get('authorization') || '')?.[1] || '';
  if (!given || !same(sha(given), env.COOP_COUNT_KEY_HASH)) return json(401, { error: 'Not allowed.' });
  if (req.method !== 'GET') return json(405, { error: 'GET only' });
  try {
    const f = await flock();
    if (f?.error) return json(409, { error: f.error });
    const t = Date.parse(f?.updated);
    if (!f || typeof f.name !== 'string' || !Number.isInteger(f.count) || f.count < 0 || !Number.isFinite(t)) throw new Error('unexpected answer');
    return json(200, { name: f.name, count: f.count, updated: new Date(t).toISOString() });
  } catch (e) {
    console.error('[coop-flock]', e.message);
    return json(502, { error: 'GalaxyFarm could not be read, so the flock size is unknown.' });
  }
}

export const rpcFlock = (call) => async () => {
  const res = await call('/rest/v1/rpc/coop_flock', { method: 'POST', headers: { 'content-type': 'application/json', 'content-profile': 'brain', 'accept-profile': 'brain' }, body: '{}' });
  if (!res.ok) throw new Error(`coop_flock answered ${res.status}`);
  return res.json();
};

export async function handleCoopCount(req, { env = {}, tick, claude } = {}) {
  if (!/^[0-9a-fA-F]{64}$/.test(String(env.COOP_COUNT_KEY_HASH || '')) || !env.ANTHROPIC_API_KEY) return json(503, { error: 'Coop counting is not set up.' });
  const given = /^Bearer (.+)$/.exec(req.headers.get('authorization') || '')?.[1] || '';
  if (!given || !same(sha(given), env.COOP_COUNT_KEY_HASH)) return json(401, { error: 'Not allowed.' });
  if (req.method !== 'POST') return json(405, { error: 'POST only' });

  const raw = await req.text();
  if (raw.length > MAX_B64 + 2000) return json(413, { error: 'Picture too large; send a 1280x720 JPEG.' });
  let b;
  try { b = JSON.parse(raw); } catch { return json(400, { error: 'Send JSON with image_base64.' }); }
  const img = String(b?.image_base64 || '').replace(/^data:image\/jpeg;base64,/, '');
  if (!img || img.length > MAX_B64 || !/^[A-Za-z0-9+/=]+$/.test(img) || !img.startsWith('/9j/')) return json(400, { error: 'image_base64 must be a JPEG (base64), at most about 1.2 MB.' });

  try {
    if (!(await tick(Number(env.COOP_COUNT_DAILY) || 40))) return json(429, { error: 'Daily limit for coop counts reached.' });
  } catch (e) {
    console.error('[coop-count] limit', e.message);
    return json(502, { error: 'Could not check the daily limit.' });
  }

  try {
    const r = await claude.messages.create({
      model: env.COOP_MODEL || MODEL,
      max_tokens: 400,
      system: SYSTEM,
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: img } },
        { type: 'text', text: 'Count the chickens in each area.' },
      ] }],
    });
    if (r.stop_reason === 'refusal') return json(502, { error: 'The model declined to count this picture.' });
    const text = (r.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
    const out = parseCount(text);
    return json(200, { count: out.count, by_area: out.by_area, confident: out.confident, note: out.note });
  } catch (e) {
    console.error('[coop-count]', e.message);
    return json(502, { error: e.message.startsWith('The model') ? e.message : 'The count could not be made. Try again.' });
  }
}
