/*
 * Wren's claim store, connector side (cognitive pipeline stage 1, shadow mode).
 * Claims arrive as plain text; this embeds them with the wren-embed Supabase edge function
 * (built-in gte-small, 384 numbers) and hands the vectors to the database functions
 * brain.key_wren_claims_near / brain.key_wren_claims_add.
 * The shared secret is read from the database (brain.wren_embed_secret(), service role only) and cached for a minute,
 * so there is nothing to set on Netlify. Optional: WREN_EMBED_URL, default <SUPABASE_URL>/functions/v1/wren-embed
 */
import { SUPABASE_URL } from '../../src/config/supabase.js';

const env = (k, d = '') => process.env[k] || d;
const MAX = 40;
const clip = (v, n) => (typeof v === 'string' ? v.trim().slice(0, n) : '');

/** Texts from a tool's `claims` argument: strings, or objects with text. Empty and over-long are cut. */
export function claimTexts(list) {
  return (Array.isArray(list) ? list : []).slice(0, MAX).map((c) => clip(typeof c === 'string' ? c : c?.text, 600));
}

/** The claims to store, shaped for the database (embedding added later). Texts under 8 characters are dropped. */
export function claimRows(list) {
  return (Array.isArray(list) ? list : []).slice(0, MAX).map((c) => ({
    text: clip(c?.text, 600),
    interest: clip(c?.interest, 80),
    urls: (Array.isArray(c?.urls) ? c.urls : []).filter((u) => typeof u === 'string' && /^https?:\/\//.test(u)).slice(0, 5).map((u) => u.slice(0, 500)),
    importance: Number.isInteger(c?.importance) ? Math.min(10, Math.max(1, c.importance)) : 5,
    supersedes: /^[0-9a-f-]{36}$/.test(c?.supersedes || '') ? c.supersedes : undefined,
  })).filter((c) => c.text.length >= 8);
}

const cache = { value: '', at: 0 };
/** The shared secret, from the database. */
export async function embedSecret(rpc) {
  if (cache.value && Date.now() - cache.at < 60_000) return cache.value;
  const v = await rpc('wren_embed_secret', {});
  if (typeof v !== 'string' || !v) throw new Error('the embedding secret is not set up (run the wren_embed_secret migration)');
  cache.value = v; cache.at = Date.now();
  return v;
}

export async function embed(texts, secret, fetchImpl = fetch) {
  if (!texts.length) return [];
  if (!secret) throw new Error('no embedding secret');
  const url = env('WREN_EMBED_URL', `${SUPABASE_URL.replace(/\/$/, '')}/functions/v1/wren-embed`);
  const r = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-wren-secret': secret }, body: JSON.stringify({ texts }) });
  if (!r.ok) throw new Error(`the embedding service answered ${r.status}`);
  const { embeddings } = await r.json();
  if (!Array.isArray(embeddings) || embeddings.length !== texts.length || embeddings.some((e) => !Array.isArray(e) || e.length !== 384)) throw new Error('the embedding service returned something unexpected');
  return embeddings;
}

/** wren_claims_check: for each claim text, the nearest stored claims. Returns the text for the model. */
export async function checkClaims(a, rpc, h, fetchImpl) {
  const texts = claimTexts(a.claims).filter((t) => t.length >= 8);
  if (!texts.length) return { error: 'wren_claims_check needs claims: a list of statements of at least 8 characters.' };
  const k = Number.isInteger(a.k) ? Math.min(10, Math.max(1, a.k)) : 3;
  const vecs = await embed(texts, await embedSecret(rpc), fetchImpl);
  const near = await rpc('key_wren_claims_near', { key_hash: h, p: { k, items: vecs.map((embedding) => ({ embedding })) } });
  return { body: JSON.stringify(texts.map((text, i) => ({ text, near: near?.[i] || [] }))) };
}

/** wren_claims_add: embed and store claims. */
export async function addClaims(a, rpc, h, fetchImpl) {
  const rows = claimRows(a.claims);
  if (!rows.length) return { error: 'wren_claims_add needs claims, each with text of at least 8 characters.' };
  const vecs = await embed(rows.map((r) => r.text), await embedSecret(rpc), fetchImpl);
  const r = await rpc('key_wren_claims_add', { key_hash: h, p: { origin: clip(a.origin, 120), claims: rows.map((c, i) => ({ ...c, embedding: vecs[i] })) } });
  return { body: JSON.stringify(r) };
}
