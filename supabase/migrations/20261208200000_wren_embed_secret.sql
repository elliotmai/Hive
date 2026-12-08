/*
 * The shared secret between Hive's Netlify functions and the wren-embed edge function lives here, generated in the
 * database, so nobody has to type or paste it. Both sides read it with the service role; rotate it with:
 *   update brain.wren_config set value = encode(extensions.gen_random_bytes(24), 'hex'), updated_at = now() where key = 'embed_secret';
 */
create table if not exists brain.wren_config (
  key        text primary key,
  value      text not null,
  updated_at timestamptz not null default now()
);
alter table brain.wren_config enable row level security;   -- no policies: only the function below reads it
insert into brain.wren_config (key, value) values ('embed_secret', encode(extensions.gen_random_bytes(24), 'hex')) on conflict (key) do nothing;

create or replace function brain.wren_embed_secret() returns text
language sql stable security definer set search_path = '' as $$
  select value from brain.wren_config where key = 'embed_secret'
$$;
revoke execute on function brain.wren_embed_secret() from public, anon, authenticated;
grant execute on function brain.wren_embed_secret() to service_role;
