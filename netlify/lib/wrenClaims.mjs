/*
 * Wren's claim store, connector side (cognitive pipeline stage 1, shadow mode).
 * Claims arrive as plain text; this embeds them with the wren-embed Supabase edge function
 * (built-in gte-small, 384 numbers) and hands the vectors to the database functions
 * brain.key_wren_claims_near / brain.key_wren_claims_add.
 *   WREN_EMBED_SECRET  Secret. Shared with the edge function secret of the same name.
 *   WREN_EMBED_URL     Optional. Default: <SUPABASE_URL>/functions/v1/wren-embed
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

export async function embed(texts, fetchImpl = fetch) {
  if (!texts.length) return [];
  const secret = env('WREN_EMBED_SECRET');
  if (!secret) throw new Error('WREN_EMBED_SECRET is not set on Hive');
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
  const vecs = await embed(texts, fetchImpl);
  const near = await rpc('key_wren_claims_near', { key_hash: h, p: { k, items: vecs.map((embedding) => ({ embedding })) } });
  return { body: JSON.stringify(texts.map((text, i) => ({ text, near: near?.[i] || [] }))) };
}

/** wren_claims_add: embed and store claims. */
export async function addClaims(a, rpc, h, fetchImpl) {
  const rows = claimRows(a.claims);
  if (!rows.length) return { error: 'wren_claims_add needs claims, each with text of at least 8 characters.' };
  const vecs = await embed(rows.map((r) => r.text), fetchImpl);
  const r = await rpc('key_wren_claims_add', { key_hash: h, p: { origin: clip(a.origin, 120), claims: rows.map((c, i) => ({ ...c, embedding: vecs[i] })) } });
  return { body: JSON.stringify(r) };
}
