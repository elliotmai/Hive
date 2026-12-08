/*
 * Who a chatbot tool call is for, and acting as them.
 *
 * The Hive Brain connector knows a caller only by their brain key's hash.
 * brain.key_user turns that into their Hive (Supabase) account; the account's
 * email comes from Supabase's admin API, so a Hive pass can name it.
 *
 * In the database the tools never use the service role to change anything.
 * They log in as `hive_actor` (HIVE_ACTOR_DATABASE_URL, a login that can only
 * become `authenticated`; supabase/migrations/20261130000000_hive_actor.sql)
 * and, inside one transaction, take the person's role and claims the way
 * Supabase's own API does. Row security and every app's write guard
 * (wander.guard, kitchen's household rule, …) then decide exactly as they do
 * when the person uses the app.
 */
import postgres from 'postgres';
import { brainRpc } from '../brain.mjs';
import { env, onProd } from '../shared.mjs';

export class Unconfigured extends Error {}

/** The person a key hash belongs to: { uid, email, email_verified, name }. Throws Revoked-style 401s through brainRpc. */
export async function personFor(call, keyHash, { fetchUser = adminUser } = {}) {
  const r = await brainRpc(call, 'key_user', { key_hash: keyHash });
  if (r.status === 401) throw Object.assign(new Error('Unknown or revoked brain key'), { revoked: true });
  if (r.status !== 200 || typeof r.body !== 'string') throw new Error(r.body?.error || 'Could not tell who you are');
  return personById(r.body, { fetchUser });
}

/** { uid, email, email_verified, name } for an account id. */
export async function personById(uid, { fetchUser = adminUser } = {}) {
  const u = await fetchUser(uid);
  const meta = u?.user_metadata || {};
  return {
    uid,
    email: u?.email || null,
    email_verified: Boolean(u?.email && u?.email_confirmed_at),
    name: meta.display_name || meta.full_name || meta.name || null,
  };
}

/** A Hive account by id, from Supabase's admin API (null when it can't be read). */
export async function adminUser(uid) {
  const url = env('SUPABASE_URL');
  const key = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return null;
  const res = await fetch(`${url}/auth/v1/admin/users/${encodeURIComponent(uid)}`, {
    headers: { apikey: key, authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(5000),
  });
  return res.ok ? res.json() : null;
}

let pool = null;

/** The `hive_actor` connection, one per function instance. */
export function actorDb(url = env(onProd() ? 'HIVE_ACTOR_DATABASE_URL' : 'HIVE_DEV_ACTOR_DATABASE_URL')) {
  if (!url || !/^postgres(ql)?:\/\//.test(url)) {
    throw new Unconfigured(onProd()
      ? 'Set HIVE_ACTOR_DATABASE_URL on the Hive site to let the chatbot read and change the apps.'
      : 'Set HIVE_DEV_ACTOR_DATABASE_URL (branch deploys only) so the dev chatbot uses the dev database, never production.');
  }
  if (pool?.url !== url) {
    void pool?.sql.end({ timeout: 1 });
    // Supavisor's transaction mode has no prepared statements.
    pool = { url, sql: postgres(url, { prepare: false, max: 3, idle_timeout: 20, connect_timeout: 8, ssl: 'require' }) };
  }
  return pool.sql;
}

/** The claims Supabase's API would give this person's own requests. */
export const claimsFor = (person) => ({
  sub: person.uid,
  role: 'authenticated',
  aud: 'authenticated',
  email: person.email || undefined,
  is_anonymous: false,
});

/**
 * Run `fn(tx)` as `person`, in one transaction: their role and claims, so row
 * security and the apps' guards apply. `sql` is a postgres.js instance.
 */
export async function asPerson(sql, person, fn) {
  if (!person?.uid) throw new Error('No person to act as');
  return sql.begin(async (tx) => {
    await tx`select set_config('request.jwt.claims', ${JSON.stringify(claimsFor(person))}, true),
                    set_config('request.jwt.claim.sub', ${person.uid}, true),
                    set_config('role', 'authenticated', true)`;
    return fn(tx);
  });
}
