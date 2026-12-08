// Embeds short texts with Supabase's built-in gte-small (384 numbers each) for Wren's claim store.
// Deployed with the Supabase connector (verify_jwt off). The caller proves itself with the shared secret kept in
// brain.wren_config (read here with the service role, never printed; rotate it in SQL, see the migration).
//   POST { "texts": ["...", ...] }  (at most 60, each cut at 1000 characters)
//   header x-wren-secret: the shared secret
// Returns { "embeddings": [[...], ...] }. gte-small is English only.
const session = new Supabase.ai.Session('gte-small');
const URL_ = Deno.env.get('SUPABASE_URL') ?? '';
const KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
let cached = { value: '', at: 0 };

async function secret(): Promise<string> {
  if (cached.value && Date.now() - cached.at < 60_000) return cached.value;
  const r = await fetch(`${URL_}/rest/v1/rpc/wren_embed_secret`, {
    method: 'POST',
    headers: { apikey: KEY, authorization: `Bearer ${KEY}`, 'content-type': 'application/json', 'content-profile': 'brain' },
    body: '{}',
  });
  if (!r.ok) return '';
  cached = { value: String(await r.json()), at: Date.now() };
  return cached.value;
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return new Response('POST only', { status: 405 });
  const want = await secret();
  if (!want || req.headers.get('x-wren-secret') !== want) return new Response('no', { status: 401 });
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
