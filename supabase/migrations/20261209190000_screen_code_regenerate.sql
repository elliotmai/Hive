-- Regenerate a screen's code: an owner makes a fresh pairing code for a screen
-- that already exists. Whoever redeems it is signed in as that same screen
-- account (same name, household and settings), so nothing is removed or re-made.
-- Like any code it lasts 10 minutes and works once; making a new one (for this
-- or any screen, or a new screen) replaces the household's unused code.

alter table core.screen_codes add column screen_id uuid references core.screens (user_id) on delete cascade;

drop function core.create_screen_code(uuid, text);
create function core.create_screen_code(hid uuid, screen_name text default 'Kitchen screen', for_screen uuid default null)
returns table (code text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- no 0/O, 1/I
  c text := '';
  clean text := btrim(coalesce(screen_name, ''));
  r bytea := uuid_send(gen_random_uuid());
  i int;
begin
  if not core.is_owner(hid) or core.is_screen() then
    raise exception 'only an owner can add a household screen' using errcode = '42501';
  end if;
  if for_screen is not null then
    select s.name into clean from core.screens s where s.user_id = for_screen and s.household_id = hid;
    if not found then
      raise exception 'that is not one of this household''s screens' using errcode = '42501';
    end if;
  end if;
  if clean = '' then clean := 'Kitchen screen'; end if;
  foreach i in array array[0, 1, 2, 3, 4, 5, 10, 11] loop
    c := c || substr(alphabet, 1 + (get_byte(r, i) % 32), 1);
  end loop;
  delete from core.screen_codes s where s.household_id = hid and s.used_at is null;
  insert into core.screen_codes (code, household_id, name, created_by, screen_id)
    values (c, hid, left(clean, 60), auth.uid(), for_screen);
  return query select s.code, s.expires_at from core.screen_codes s where s.code = c;
end $$;

drop function core.claim_screen_code(text);
create function core.claim_screen_code(raw text)
returns table (household_id uuid, name text, created_by uuid, screen_id uuid)
language sql security definer set search_path = '' as $$
  update core.screen_codes s set used_at = now()
  where s.code = upper(regexp_replace(coalesce(raw, ''), '[^A-Za-z0-9]', '', 'g'))
    and s.used_at is null and s.expires_at > now()
    and exists (select 1 from core.household_members m where m.household_id = s.household_id and m.user_id = s.created_by and m.role = 'owner')
  returning s.household_id, s.name, s.created_by, s.screen_id
$$;

revoke execute on function core.create_screen_code(uuid, text, uuid), core.claim_screen_code(text) from public, anon, authenticated;
grant execute on function core.create_screen_code(uuid, text, uuid) to authenticated;
grant execute on function core.create_screen_code(uuid, text, uuid), core.claim_screen_code(text) to service_role;
