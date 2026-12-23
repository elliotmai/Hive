/*
 * Folks is its own app (repo hive-folks, on Vercel) and calls Hive's /api/folks* from its own address with the Hive
 * sign-in. Adds the CORS headers for that address only, and answers its preflight.
 */
const FOLKS_APP = /^https:\/\/hive-folks(-[a-z0-9-]+)?\.vercel\.app$/;

export function withCors(req, res) {
  const origin = req.headers.get('origin') || '';
  if (!FOLKS_APP.test(origin)) return res;
  const out = new Response(res.body, res);
  out.headers.set('access-control-allow-origin', origin);
  out.headers.set('access-control-allow-headers', 'authorization, content-type');
  out.headers.set('access-control-allow-methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  out.headers.append('vary', 'origin');
  return out;
}

/** A handler wrapped so it answers preflights and carries the CORS headers. */
export const corsFor = (handle) => async (req) => withCors(req, req.method === 'OPTIONS' ? new Response(null, { status: 204 }) : await handle(req));
