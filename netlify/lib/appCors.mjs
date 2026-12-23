/*
 * Hive apps that live in their own repo (hive-folks, hive-land... on Vercel) call Hive's /api from their own address with the
 * Hive sign-in, until their server moves too. Adds the CORS headers for those addresses only, and answers their preflight.
 * (hive-kit itself is not an app, and its address is not listed.)
 */
const APP = /^https:\/\/hive-(folks|land|jobs|notes|tasks|calendar|finances|flights|auctions|brain|insights|workshop)(-[a-z0-9-]+)?\.vercel\.app$/;

export function withCors(req, res) {
  const origin = req.headers.get('origin') || '';
  if (!APP.test(origin)) return res;
  const out = new Response(res.body, res);
  out.headers.set('access-control-allow-origin', origin);
  out.headers.set('access-control-allow-headers', 'authorization, content-type, x-hive-pass');
  out.headers.set('access-control-allow-methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  out.headers.append('vary', 'origin');
  return out;
}

/** A handler wrapped so it answers preflights and carries the CORS headers. */
export const corsFor = (handle) => async (req) => withCors(req, req.method === 'OPTIONS' ? new Response(null, { status: 204 }) : await handle(req));

/**
 * For a function that already answers its own CORS for the older apps (calendar, usage, tickets, hive-pass): the apps in their own
 * repos get the full set here, everyone else still goes to the function's own handling.
 */
export const corsAlso = (handle) => async (req, ...rest) => {
  if (!APP.test(req.headers.get('origin') || '')) return handle(req, ...rest);
  return withCors(req, req.method === 'OPTIONS' ? new Response(null, { status: 204 }) : await handle(req, ...rest));
};
