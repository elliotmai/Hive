/*
 * Hive apps that live in their own repo (hive-folks, hive-land... on Vercel) call Hive's /api from their own address with the
 * Hive sign-in, until their server moves too. Adds the CORS headers for those addresses only, and answers their preflight.
 * (hive-kit itself is not an app, and its address is not listed.)
 */
const APP = /^https:\/\/hive-(folks|land|jobs|notes|tasks)(-[a-z0-9-]+)?\.vercel\.app$/;

export function withCors(req, res) {
  const origin = req.headers.get('origin') || '';
  if (!APP.test(origin)) return res;
  const out = new Response(res.body, res);
  out.headers.set('access-control-allow-origin', origin);
  out.headers.set('access-control-allow-headers', 'authorization, content-type');
  out.headers.set('access-control-allow-methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  out.headers.append('vary', 'origin');
  return out;
}

/** A handler wrapped so it answers preflights and carries the CORS headers. */
export const corsFor = (handle) => async (req) => withCors(req, req.method === 'OPTIONS' ? new Response(null, { status: 204 }) : await handle(req));
