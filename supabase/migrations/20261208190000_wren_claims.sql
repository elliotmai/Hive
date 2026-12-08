/*
 * Wren's claim store (cognitive pipeline stage 1): one atomic statement per row, with a 384-number
 * embedding (Supabase gte-small), so Wren can ask "what do I already know near this?" by meaning.
 * Shadow mode: the daemon stores and compares claims but nothing about its choices depends on this yet.
 * Rows are only reached through the two key functions below (the Brain connector's wren_claims_* tools).
 * Exact search, no vector index: a few thousand rows scan in milliseconds, and an index would add disk IO.
 */
create extension if not exists vector with schema extensions;

create table if not exists brain.wren_claims (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null,
  interest     text not null default '',
  text         text not null check (length(text) between 8 and 600),
  source_urls  text[] not null default '{}',
  importance   smallint not null default 5 check (importance between 1 and 10),
  embedding    extensions.vector(384) not null,
  supersedes   uuid references brain.wren_claims(id) on delete set null,
  origin       text not null default '',
  created_at   timestamptz not null default now()
);
alter table brain.wren_claims enable row level security;   -- no policies: only the security definer functions read it
create index if not exists wren_claims_household_idx on brain.wren_claims (household_id, created_at desc);

/*
 * Nearest stored claims for each query embedding.
 *   p = { "k": 3, "items": [ { "embedding": [ ...384 numbers... ] } ] }
 * Returns a jsonb array, one entry per item: [ { id, text, interest, cos, created_at } ... ] best first.
 */
create function brain.key_wren_claims_near(key_hash text, p jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me  uuid := brain.key_user(key_hash);
  hid uuid := brain.home_of(me);
  k   integer := least(greatest(coalesce((p ->> 'k')::integer, 3), 1), 10);
  it  jsonb;
  out jsonb := '[]'::jsonb;
  q   extensions.vector;
begin
  if hid is null then raise exception 'join a household first' using errcode = 'invalid_parameter_value'; end if;
  if jsonb_array_length(coalesce(p -> 'items', '[]'::jsonb)) > 60 then
    raise exception 'at most 60 items at a time' using errcode = 'invalid_parameter_value';
  end if;
  for it in select * from jsonb_array_elements(coalesce(p -> 'items', '[]'::jsonb)) loop
    q := (it ->> 'embedding')::extensions.vector;
    out := out || jsonb_build_array(coalesce((
      select jsonb_agg(jsonb_build_object('id', n.id, 'text', n.text, 'interest', n.interest,
                                          'cos', round((1 - (n.embedding operator(extensions.<=>) q))::numeric, 4), 'created_at', n.created_at)
                       order by n.embedding operator(extensions.<=>) q)
        from (select c.* from brain.wren_claims c where c.household_id = hid
               order by c.embedding operator(extensions.<=>) q limit k) n), '[]'::jsonb));
  end loop;
  return out;
end $$;

/*
 * Store claims.
 *   p = { "origin": "study-batch-id or backfill", "claims": [ { text, interest, urls[], importance 1-10,
 *         embedding[384], supersedes (uuid, optional) } ] }
 * Returns { added: n, ids: [...] }. A claim whose exact text (same interest) is already stored is skipped.
 */
create function brain.key_wren_claims_add(key_hash text, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  me  uuid := brain.key_user(key_hash);
  hid uuid := brain.home_of(me);
  c   jsonb;
  nid uuid;
  ids uuid[] := '{}';
begin
  if hid is null then raise exception 'join a household first' using errcode = 'invalid_parameter_value'; end if;
  if jsonb_array_length(coalesce(p -> 'claims', '[]'::jsonb)) > 60 then
    raise exception 'at most 60 claims at a time' using errcode = 'invalid_parameter_value';
  end if;
  for c in select * from jsonb_array_elements(coalesce(p -> 'claims', '[]'::jsonb)) loop
    if exists (select 1 from brain.wren_claims x where x.household_id = hid
                  and x.interest = left(coalesce(c ->> 'interest', ''), 80) and x.text = left(btrim(c ->> 'text'), 600)) then
      continue;
    end if;
    insert into brain.wren_claims (household_id, interest, text, source_urls, importance, embedding, supersedes, origin)
    values (hid, left(coalesce(c ->> 'interest', ''), 80), left(btrim(c ->> 'text'), 600),
            coalesce((select array_agg(u) from jsonb_array_elements_text(coalesce(c -> 'urls', '[]'::jsonb)) u where u ~ '^https?://'), '{}'),
            least(greatest(coalesce((c ->> 'importance')::integer, 5), 1), 10),
            (c ->> 'embedding')::extensions.vector,
            nullif(c ->> 'supersedes', '')::uuid, left(coalesce(p ->> 'origin', ''), 120))
    returning id into nid;
    ids := ids || nid;
  end loop;
  return jsonb_build_object('added', coalesce(array_length(ids, 1), 0), 'ids', to_jsonb(ids));
end $$;

revoke execute on function brain.key_wren_claims_near(text, jsonb), brain.key_wren_claims_add(text, jsonb) from public, anon, authenticated;
grant execute on function brain.key_wren_claims_near(text, jsonb), brain.key_wren_claims_add(text, jsonb) to service_role;
