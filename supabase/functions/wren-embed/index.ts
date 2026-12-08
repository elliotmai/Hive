// Embeds short texts with Supabase's built-in gte-small (384 numbers each) for Wren's claim store.
// Deployed with the Supabase connector (verify_jwt off; the shared secret below is the check).
//   POST { "texts": ["...", ...] }  (at most 60, each cut at 1000 characters)
//   header x-wren-secret: the WREN_EMBED_SECRET function secret
// Returns { "embeddings": [[...], ...] }. gte-small is English only.
const session = new Supabase.ai.Session('gte-small');
const SECRET = Deno.env.get('WREN_EMBED_SECRET') ?? '';

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return new Response('POST only', { status: 405 });
  if (!SECRET || req.headers.get('x-wren-secret') !== SECRET) return new Response('no', { status: 401 });
  let body: { texts?: unknown };
  try { body = await req.json(); } catch { return new Response('bad json', { status: 400 }); }
  const texts = Array.isArray(body.texts) ? body.texts.slice(0, 60).map((t) => String(t ?? '').slice(0, 1000)) : [];
  const embeddings: number[][] = [];
  for (const t of texts) {
    const e = await session.run(t, { mean_pool: true, normalize: true });
    embeddings.push(Array.from(e as ArrayLike<number>).map((x) => Math.round(x * 1e5) / 1e5));
  }
  return Response.json({ embeddings });
});
