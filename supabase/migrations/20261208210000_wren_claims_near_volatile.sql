/* key_wren_claims_near calls brain.key_user, which writes (last_used_at), so it must be volatile like every other key_* function. */
create or replace function brain.key_wren_claims_near(key_hash text, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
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
